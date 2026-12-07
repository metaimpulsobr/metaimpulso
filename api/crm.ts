// CRM do site: login com Google, lista de leads, atualização de etapa/anotações, exclusão (LGPD)
// e exportação em planilha (CSV). Os leads ficam no Redis da Vercel (Upstash), gravados por api/lead.ts.
//
// Env (Vercel → Settings → Environment Variables):
//   KV_REST_API_URL / KV_REST_API_TOKEN   criados ao conectar o Upstash Redis (Storage) ao projeto
//                                         (também aceita UPSTASH_REDIS_REST_URL / UPSTASH_REDIS_REST_TOKEN)
//   REDIS_URL                             alternativa: criado ao conectar o "Redis" (Redis Cloud) da Vercel
//   VITE_GOOGLE_CLIENT_ID                 ID do cliente OAuth do Google (tipo "Aplicativo da Web")
//   CRM_ALLOWED_EMAILS                    e-mails que podem entrar, separados por vírgula
//   CRM_SESSION_SECRET                    opcional; sem ele a sessão é assinada com uma chave derivada do token do Redis
//
// Aba "Desempenho do site" (op=metrics), opcionais:
//   VERCEL_ANALYTICS_TOKEN                token da Vercel (Account Settings → Tokens) para ler o Web Analytics
//   VERCEL_ANALYTICS_PROJECT / VERCEL_ANALYTICS_TEAM   padrão: projeto "metaimpulso" do time atual
//   GSC_SERVICE_ACCOUNT_JSON              chave JSON de uma conta de serviço do Google adicionada como
//                                         usuário (restrito) no Search Console
//   GSC_SITE                              padrão: sc-domain:metaimpulso.com.br
//
// Conferência no Google (op=gcheck), opcional:
//   GOOGLE_PLACES_API_KEY                 chave da Places API (New), restrita a essa API
//
// Security (CIPHER): Google ID token verified by Google (tokeninfo) + audience/issuer/expiry/email_verified
// + allowlist; session = HMAC-signed HttpOnly/Secure/SameSite=Strict cookie scoped to /api/crm (12 h);
// every write checks the Origin; inputs validated and capped. Self-contained on purpose (see api/lead.ts).

import { createClient } from 'redis'

const COOKIE = 'mi_crm'
const SESSION_HOURS = 12
const KEY_PREFIX = 'mi:'
const MAX_LEADS = 2000

export const STAGES = [
  'Novo',
  'Contatado',
  'Reunião agendada',
  'Reunião realizada',
  'Proposta enviada',
  'Negociação',
  'Ganho',
  'Perdido',
  'Opt-out',
] as const

const ALLOWED_ORIGINS = [/^(www\.)?metaimpulso\.com\.br$/, /\.vercel\.app$/, /^localhost(:\d+)?$/, /^127\.0\.0\.1(:\d+)?$/]

// ---------- helpers ----------
function json(status: number, body: object, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex', ...headers },
  })
}

const str = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '')

function sameOrigin(request: Request) {
  const origin = request.headers.get('origin')
  if (!origin) return false
  try {
    return ALLOWED_ORIGINS.some((re) => re.test(new URL(origin).host))
  } catch {
    return false
  }
}

type RedisConfig = { kind: 'rest'; url: string; token: string; secret: string } | { kind: 'tcp'; url: string; secret: string }
function redisConfig(): RedisConfig | null {
  const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL
  const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN
  if (url && token) return { kind: 'rest', url: url.replace(/\/$/, ''), token, secret: token }
  const tcp = process.env.REDIS_URL || process.env.KV_URL
  return tcp ? { kind: 'tcp', url: tcp, secret: tcp } : null
}

type RedisCmd = (string | number)[]
async function redis(commands: RedisCmd[]): Promise<unknown[]> {
  const cfg = redisConfig()
  if (!cfg) throw new Error('storage_not_configured')
  if (cfg.kind === 'tcp') {
    const client = createClient({ url: cfg.url, socket: { connectTimeout: 5000, reconnectStrategy: false } })
    client.on('error', () => {})
    try {
      await client.connect()
      const out: unknown[] = []
      for (const c of commands) out.push(await client.sendCommand(c.map(String)))
      return out
    } catch {
      throw new Error('storage_error')
    } finally {
      client.destroy()
    }
  }
  const res = await fetch(`${cfg.url}/pipeline`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${cfg.token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(commands.map((c) => c.map(String))),
  })
  if (!res.ok) throw new Error('storage_error')
  const out = (await res.json()) as { result?: unknown; error?: string }[]
  if (out.some((r) => r.error)) throw new Error('storage_error')
  return out.map((r) => r.result)
}

const enc = new TextEncoder()
const b64url = (buf: ArrayBuffer | Uint8Array) =>
  Buffer.from(buf instanceof Uint8Array ? buf : new Uint8Array(buf)).toString('base64url')

async function hmac(data: string) {
  const secret = process.env.CRM_SESSION_SECRET || `mi-crm-session:${redisConfig()?.secret ?? ''}`
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  return b64url(await crypto.subtle.sign('HMAC', key, enc.encode(data)))
}

function safeEqual(a: string, b: string) {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diff === 0
}

function allowedEmails() {
  return (process.env.CRM_ALLOWED_EMAILS || '')
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean)
}

async function sessionCookie(email: string) {
  const payload = b64url(enc.encode(JSON.stringify({ email, exp: Date.now() + SESSION_HOURS * 3600_000 })))
  const value = `${payload}.${await hmac(payload)}`
  return `${COOKIE}=${value}; Path=/api/crm; HttpOnly; Secure; SameSite=Strict; Max-Age=${SESSION_HOURS * 3600}`
}

/** Returns the signed-in e-mail, or null. Re-checks the allowlist so removing an e-mail locks it out at once. */
async function currentUser(request: Request): Promise<string | null> {
  const cookie = (request.headers.get('cookie') || '').split(';').map((c) => c.trim()).find((c) => c.startsWith(`${COOKIE}=`))
  if (!cookie || !redisConfig()) return null
  const [payload, sig] = cookie.slice(COOKIE.length + 1).split('.')
  if (!payload || !sig || !safeEqual(sig, await hmac(payload))) return null
  try {
    const { email, exp } = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as { email: string; exp: number }
    if (typeof exp !== 'number' || exp < Date.now()) return null
    return allowedEmails().includes(email) ? email : null
  } catch {
    return null
  }
}

function setupStatus() {
  return {
    storage: Boolean(redisConfig()),
    google: Boolean(process.env.VITE_GOOGLE_CLIENT_ID),
    allowlist: allowedEmails().length > 0,
  }
}

// ---------- leads ----------
export interface CrmLead {
  id: string
  created_at: string
  status: (typeof STAGES)[number]
  next_action?: string
  next_action_date?: string
  lost_reason?: string
  deal_value?: number
  notes?: { at: string; by: string; text: string }[]
  updated_at?: string
  [field: string]: unknown
}

async function listLeads(): Promise<CrmLead[]> {
  const [ids] = (await redis([['ZREVRANGE', `${KEY_PREFIX}leads`, 0, MAX_LEADS - 1]])) as string[][]
  if (!ids || ids.length === 0) return []
  const [values] = (await redis([['MGET', ...ids.map((id) => `${KEY_PREFIX}lead:${id}`)]])) as (string | null)[][]
  return values.flatMap((v) => {
    if (!v) return []
    try {
      return [JSON.parse(v) as CrmLead]
    } catch {
      return []
    }
  })
}

async function getLead(id: string): Promise<CrmLead | null> {
  const [v] = (await redis([['GET', `${KEY_PREFIX}lead:${id}`]])) as (string | null)[]
  return v ? (JSON.parse(v) as CrmLead) : null
}

const CSV_COLUMNS: [string, string][] = [
  ['created_at', 'Data'],
  ['origin', 'Entrada'],
  ['status', 'Etapa'],
  ['lead_priority', 'Prioridade'],
  ['lead_score', 'Nota'],
  ['recommended_plan', 'Plano indicado'],
  ['companyName', 'Empresa'],
  ['userName', 'Contato'],
  ['userPhone', 'WhatsApp'],
  ['userEmail', 'E-mail'],
  ['objective', 'Objetivo'],
  ['revenue', 'Faturamento'],
  ['budget', 'Orçamento'],
  ['next_action', 'Próxima ação'],
  ['next_action_date', 'Data da próxima ação'],
  ['deal_value', 'Valor estimado (R$/mês)'],
  ['lost_reason', 'Motivo da perda'],
  ['notes', 'Anotações'],
  ['segment', 'Segmento'],
  ['region', 'Região'],
  ['google_reviews', 'Avaliações no Google'],
  ['findings', 'Achados'],
  ['prospect_message', 'Mensagem 1'],
  ['source', 'Fonte do contato'],
  ['google_link', 'Google (perfil da empresa)'],
  ['verify_status', 'Conferência'],
  ['site_url', 'Site analisado'],
  ['raiox_score', 'Nota do Raio-X'],
  ['raiox_alertas', 'Alertas do Raio-X'],
  ['form_location', 'Página do formulário'],
  ['utm_source', 'utm_source'],
  ['utm_medium', 'utm_medium'],
  ['utm_campaign', 'utm_campaign'],
  ['gclid', 'gclid'],
  ['fbclid', 'fbclid'],
  ['referrer', 'Veio de'],
  ['landing_page', 'Primeira página'],
]

// ---------- conferência no Google (prospecção) ----------
const VERIFY = ['ok', 'has_site', 'mismatch', 'closed'] as const
const VERIFY_LABEL: Record<string, string> = {
  ok: 'Confere (ainda sem site)',
  has_site: 'Já tem site',
  mismatch: 'Dados diferentes',
  closed: 'Fechou / não existe',
}

/** Google Maps link for the company: the exact profile after an automatic check, otherwise a search by name + region. */
function googleLink(l: CrmLead) {
  const check = l.gcheck as { maps_url?: string } | undefined
  if (check?.maps_url) return check.maps_url
  const q = [l.companyName, String(l.region || '').replace(/\//g, ' ')].filter(Boolean).join(' ')
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}`
}

// Links that do not count as an own website (same rule used in the prospecting).
const NOT_A_SITE = /(^|\.)(instagram|facebook|fb|wa|whatsapp|linktr|linktree|goomer|ifood|anota|aiqfome|bio|beacons|taplink|wixsite|booksy|trinks|agendor|calendly|ola\.click|cardapio|menudino|bit)(\.|$)/i

interface Place {
  displayName?: { text?: string }
  formattedAddress?: string
  nationalPhoneNumber?: string
  internationalPhoneNumber?: string
  websiteUri?: string
  rating?: number
  userRatingCount?: number
  googleMapsUri?: string
  businessStatus?: string
}

async function googleCheck(lead: CrmLead) {
  const key = process.env.GOOGLE_PLACES_API_KEY
  if (!key) throw new Error('places_not_configured')
  const res = await fetch('https://places.googleapis.com/v1/places:searchText', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Goog-Api-Key': key,
      'X-Goog-FieldMask':
        'places.displayName,places.formattedAddress,places.nationalPhoneNumber,places.internationalPhoneNumber,places.websiteUri,places.rating,places.userRatingCount,places.googleMapsUri,places.businessStatus',
    },
    body: JSON.stringify({
      textQuery: [lead.companyName, String(lead.region || '').replace(/\//g, ' ')].filter(Boolean).join(' '),
      languageCode: 'pt-BR',
      regionCode: 'BR',
      pageSize: 5,
    }),
  })
  if (!res.ok) throw new Error(`places_${res.status}`)
  const places = ((await res.json()) as { places?: Place[] }).places || []
  const want = phoneKey(lead.userPhone)
  const samePhone = (p: Place) => Boolean(want) && phoneKey(p.internationalPhoneNumber || p.nationalPhoneNumber) === want
  const place = places.find(samePhone) || places[0]
  if (!place) return { at: new Date().toISOString(), found: false }
  let site_kind: 'none' | 'link' | 'own' = 'none'
  if (place.websiteUri) {
    try {
      site_kind = NOT_A_SITE.test(new URL(place.websiteUri).hostname) ? 'link' : 'own'
    } catch {
      site_kind = 'own'
    }
  }
  return {
    at: new Date().toISOString(),
    found: true,
    name: place.displayName?.text || '',
    address: place.formattedAddress || '',
    phone: place.nationalPhoneNumber || '',
    phone_match: samePhone(place),
    website: place.websiteUri || '',
    site_kind,
    rating: place.rating ?? null,
    reviews: place.userRatingCount ?? null,
    status: place.businessStatus || '',
    maps_url: place.googleMapsUri || '',
  }
}

function toCsv(leads: CrmLead[]) {
  const cell = (v: unknown) => {
    let s = v === undefined || v === null ? '' : String(v)
    // Spreadsheet formula injection guard
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`
    return `"${s.replace(/"/g, '""')}"`
  }
  const rows = leads.map((l) =>
    CSV_COLUMNS.map(([k]) => {
      if (k === 'notes') return cell((l.notes || []).map((n) => `${n.at.slice(0, 10)} ${n.text}`).join(' | '))
      if (k === 'origin') return cell(l.origin === 'prospeccao' ? 'Prospecção ativa' : 'Site')
      if (k === 'google_link') return cell(l.origin === 'prospeccao' ? googleLink(l) : '')
      if (k === 'verify_status') return cell(VERIFY_LABEL[String(l.verify_status || '')] || '')
      if (k === 'created_at') return cell(new Date(l.created_at).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' }))
      return cell(l[k])
    }).join(';'),
  )
  // BOM + ";" so Excel (pt-BR) and Google Sheets open the accents and columns correctly
  return '﻿' + [CSV_COLUMNS.map(([, h]) => cell(h)).join(';'), ...rows].join('\r\n')
}

// ---------- import (prospecção ativa) ----------
// Companies found by outbound prospecting (public corporate data only, with the source of each contact).
// They enter as status "Novo" with origin "prospeccao", so they never mix with the site's inbound leads.
const MAX_IMPORT = 500
const PRIORITY_IN: Record<string, string> = { alta: 'alta', media: 'media', média: 'media', baixa: 'baixa' }
const phoneKey = (v: unknown) => String(v ?? '').replace(/\D/g, '').replace(/^55(?=\d{10,11}$)/, '')

async function importProspects(items: unknown[], user: string) {
  const existing = new Set((await listLeads()).map((l) => phoneKey(l.userPhone)).filter(Boolean))
  const now = new Date()
  const commands: RedisCmd[] = []
  let created = 0
  let duplicates = 0
  let invalid = 0
  for (const raw of items) {
    const it = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
    const company = str(it.company, 120)
    const phone = str(it.phone, 30)
    const key = phoneKey(phone)
    if (!company || key.length < 10 || key.length > 11) {
      invalid++
      continue
    }
    if (existing.has(key)) {
      duplicates++
      continue
    }
    existing.add(key)
    const date = str(it.next_date, 10)
    const rating = Number(it.rating)
    const reviews = Number(it.reviews)
    const id = crypto.randomUUID()
    const at = new Date(now.getTime() + created).toISOString() // keeps the file order in the list
    const lead: CrmLead = {
      id,
      created_at: at,
      status: 'Novo',
      origin: 'prospeccao',
      prospect_list: str(it.list, 80) || 'Prospecção',
      companyName: company,
      userPhone: phone,
      segment: str(it.segment, 60),
      region: str(it.region, 120),
      uf: str(it.uf, 2).toUpperCase(),
      lead_priority: PRIORITY_IN[str(it.priority, 10).toLowerCase()] || 'baixa',
      findings: str(it.findings, 600),
      prospect_message: str(it.message, 1200),
      prospect_notes: str(it.notes, 400),
      source: str(it.source, 500),
      next_action: str(it.next_action, 300) || 'Enviar a Mensagem 1 pelo WhatsApp (manual, conferir antes se ainda não tem site)',
      next_action_date: /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : '',
      notes: [{ at, by: user, text: `Importado da lista "${str(it.list, 80) || 'Prospecção'}"` }],
    }
    if (Number.isFinite(rating) && rating > 0 && rating <= 5) lead.google_rating = Math.round(rating * 10) / 10
    if (Number.isFinite(reviews) && reviews > 0) lead.google_reviews = Math.round(reviews)
    commands.push(['SET', `${KEY_PREFIX}lead:${id}`, JSON.stringify(lead)], ['ZADD', `${KEY_PREFIX}leads`, Date.parse(at), id])
    created++
  }
  for (let i = 0; i < commands.length; i += 100) await redis(commands.slice(i, i + 100))
  return { created, duplicates, invalid }
}

// ---------- métricas do site (Vercel Web Analytics + Google Search Console) ----------
const METRICS_TTL = 3600 // seconds: the APIs update a few times a day at most
type Row = Record<string, string | number>

function vercelConfig() {
  const token = process.env.VERCEL_ANALYTICS_TOKEN
  if (!token) return null
  return {
    token,
    project: process.env.VERCEL_ANALYTICS_PROJECT || process.env.VERCEL_PROJECT_ID || 'metaimpulso',
    team: process.env.VERCEL_ANALYTICS_TEAM || 'team_pD36oVeRXFtfvlzXiAJLLmAI', // time da Meta Impulso na Vercel (não é segredo)
  }
}

async function vercelAggregate(by: string, since: string, until: string, limit = 10): Promise<Row[]> {
  const cfg = vercelConfig()
  if (!cfg) return []
  const qs = new URLSearchParams({ projectId: cfg.project, by, since, until, limit: String(limit) })
  if (cfg.team) qs.set('teamId', cfg.team)
  const res = await fetch(`https://api.vercel.com/v1/query/web-analytics/visits/aggregate?${qs}`, {
    headers: { Authorization: `Bearer ${cfg.token}` },
  })
  if (!res.ok) throw new Error(`vercel_${res.status}`)
  return ((await res.json()) as { data?: Row[] }).data || []
}

function gscAccount(): { email: string; key: string } | null {
  const raw = process.env.GSC_SERVICE_ACCOUNT_JSON
  if (!raw) return null
  try {
    const j = JSON.parse(raw) as { client_email?: string; private_key?: string }
    return j.client_email && j.private_key ? { email: j.client_email, key: j.private_key } : null
  } catch {
    return null
  }
}

async function googleAccessToken(): Promise<string> {
  const sa = gscAccount()
  if (!sa) throw new Error('gsc_not_configured')
  const now = Math.floor(Date.now() / 1000)
  const part = (o: object) => b64url(enc.encode(JSON.stringify(o)))
  const unsigned = `${part({ alg: 'RS256', typ: 'JWT' })}.${part({
    iss: sa.email,
    scope: 'https://www.googleapis.com/auth/webmasters.readonly',
    aud: 'https://oauth2.googleapis.com/token',
    iat: now,
    exp: now + 3600,
  })}`
  const der = Buffer.from(sa.key.replace(/\\n/g, '\n').replace(/-----[A-Z ]+-----/g, '').replace(/\s+/g, ''), 'base64')
  const key = await crypto.subtle.importKey('pkcs8', der, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign'])
  const jwt = `${unsigned}.${b64url(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, enc.encode(unsigned)))}`
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: jwt }),
  })
  if (!res.ok) throw new Error('gsc_auth_failed')
  return ((await res.json()) as { access_token: string }).access_token
}

interface GscRow {
  keys?: string[]
  clicks: number
  impressions: number
  ctr: number
  position: number
}
async function gscQuery(token: string, body: object): Promise<GscRow[]> {
  const site = process.env.GSC_SITE || 'sc-domain:metaimpulso.com.br'
  const res = await fetch(`https://www.googleapis.com/webmasters/v3/sites/${encodeURIComponent(site)}/searchAnalytics/query`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  if (res.status === 403) throw new Error('gsc_forbidden')
  if (!res.ok) throw new Error(`gsc_${res.status}`)
  return ((await res.json()) as { rows?: GscRow[] }).rows || []
}

const ymd = (d: Date) => d.toISOString().slice(0, 10)
const daysAgo = (n: number) => new Date(Date.now() - n * 86400000)
const round = (n: number, digits = 1) => Math.round(n * 10 ** digits) / 10 ** digits

async function vercelMetrics(days: number) {
  const until = new Date().toISOString()
  const since = daysAgo(days).toISOString()
  const prevSince = daysAgo(days * 2).toISOString()
  const [totals, prev, byDay, pages, referrers, devices, countries, utm] = await Promise.all([
    vercelAggregate('environment', since, until, 1),
    vercelAggregate('environment', prevSince, since, 1),
    vercelAggregate('day', since, until, 100),
    vercelAggregate('requestPath', since, until, 10),
    vercelAggregate('referrerHostname', since, until, 8),
    vercelAggregate('deviceType', since, until, 5),
    vercelAggregate('country', since, until, 6),
    vercelAggregate('utmSource', since, until, 6),
  ])
  const sum = (rows: Row[], k: string) => rows.reduce((s, r) => s + (Number(r[k]) || 0), 0)
  const list = (rows: Row[], dim: string) =>
    rows.map((r) => ({ name: String(r[dim] || '(sem informação)'), visitors: Number(r.visitors) || 0, pageviews: Number(r.pageviews) || 0 }))
  return {
    visitors: sum(totals, 'visitors'),
    pageviews: sum(totals, 'pageviews'),
    prevVisitors: sum(prev, 'visitors'),
    prevPageviews: sum(prev, 'pageviews'),
    daily: byDay.map((r) => ({ date: String(r.timestamp || r.day || '').slice(0, 10), visitors: Number(r.visitors) || 0, pageviews: Number(r.pageviews) || 0 })),
    pages: list(pages, 'requestPath'),
    referrers: list(referrers, 'referrerHostname'),
    devices: list(devices, 'deviceType'),
    countries: list(countries, 'country'),
    utm: list(utm, 'utmSource').filter((r) => r.name !== '(sem informação)'),
  }
}

async function gscMetrics(days: number) {
  const token = await googleAccessToken()
  // Search Console data lags ~2 days; end yesterday and compare with the previous window of the same size.
  const end = daysAgo(1)
  const start = daysAgo(days)
  const prevEnd = daysAgo(days + 1)
  const prevStart = daysAgo(days * 2)
  const base = { startDate: ymd(start), endDate: ymd(end), dataState: 'all' }
  const [totals, prev, daily, queries, pages] = await Promise.all([
    gscQuery(token, base),
    gscQuery(token, { ...base, startDate: ymd(prevStart), endDate: ymd(prevEnd) }),
    gscQuery(token, { ...base, dimensions: ['date'], rowLimit: 500 }),
    gscQuery(token, { ...base, dimensions: ['query'], rowLimit: 25 }),
    gscQuery(token, { ...base, dimensions: ['page'], rowLimit: 10 }),
  ])
  const summary = (r?: GscRow) => ({
    clicks: r?.clicks || 0,
    impressions: r?.impressions || 0,
    ctr: r ? round(r.ctr * 100) : 0,
    position: r ? round(r.position) : 0,
  })
  const rows = (list: GscRow[]) =>
    list.map((r) => ({ key: r.keys?.[0] || '', clicks: r.clicks, impressions: r.impressions, ctr: round(r.ctr * 100), position: round(r.position) }))
  return {
    ...summary(totals[0]),
    prev: summary(prev[0]),
    daily: daily.map((r) => ({ date: r.keys?.[0] || '', clicks: r.clicks, impressions: r.impressions, position: round(r.position) })),
    queries: rows(queries),
    pages: rows(pages).map((p) => ({ ...p, key: p.key.replace(/^https?:\/\/[^/]+/, '') || '/' })),
    range: { start: base.startDate, end: base.endDate },
  }
}

async function siteMetrics(days: number, fresh: boolean) {
  const cacheKey = `${KEY_PREFIX}metrics:${days}`
  if (!fresh) {
    const [cached] = (await redis([['GET', cacheKey]])) as (string | null)[]
    if (cached) return JSON.parse(cached) as object
  }
  const settle = async <T>(enabled: boolean, fn: () => Promise<T>) => {
    if (!enabled) return { configured: false as const }
    try {
      return { configured: true as const, data: await fn() }
    } catch (e) {
      return { configured: true as const, error: (e as Error).message }
    }
  }
  const [analytics, search] = await Promise.all([
    settle(Boolean(vercelConfig()), () => vercelMetrics(days)),
    settle(Boolean(gscAccount()), () => gscMetrics(days)),
  ])
  const out = { days, generated_at: new Date().toISOString(), analytics, search }
  const anyError = 'error' in analytics || 'error' in search
  if (!anyError) await redis([['SET', cacheKey, JSON.stringify(out), 'EX', METRICS_TTL]])
  return out
}

// ---------- handlers ----------
async function verifyGoogle(credential: string): Promise<string | null> {
  const clientId = process.env.VITE_GOOGLE_CLIENT_ID
  if (!clientId || !credential || credential.length > 4096) return null
  const res = await fetch(`https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(credential)}`)
  if (!res.ok) return null
  const t = (await res.json()) as { aud?: string; iss?: string; exp?: string; email?: string; email_verified?: string | boolean }
  const issOk = t.iss === 'accounts.google.com' || t.iss === 'https://accounts.google.com'
  const verified = t.email_verified === true || t.email_verified === 'true'
  if (t.aud !== clientId || !issOk || !verified || !t.email || Number(t.exp) * 1000 < Date.now()) return null
  const email = t.email.toLowerCase()
  return allowedEmails().includes(email) ? email : null
}

export async function GET(request: Request): Promise<Response> {
  const op = new URL(request.url).searchParams.get('op')
  const user = await currentUser(request)

  if (op === 'me') return user ? json(200, { ok: true, email: user }) : json(401, { ok: false, setup: setupStatus() })
  if (!user) return json(401, { ok: false, error: 'unauthorized' })

  try {
    if (op === 'leads') return json(200, { ok: true, leads: await listLeads(), stages: STAGES, places: Boolean(process.env.GOOGLE_PLACES_API_KEY) })
    if (op === 'metrics') {
      const params = new URL(request.url).searchParams
      const days = [7, 28, 90].includes(Number(params.get('days'))) ? Number(params.get('days')) : 28
      return json(200, { ok: true, ...(await siteMetrics(days, params.get('fresh') === '1')) })
    }
    if (op === 'export') {
      const stamp = new Date().toISOString().slice(0, 10)
      return new Response(toCsv(await listLeads()), {
        status: 200,
        headers: {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': `attachment; filename="leads-meta-impulso-${stamp}.csv"`,
          'Cache-Control': 'no-store',
        },
      })
    }
  } catch (e) {
    return json(503, { ok: false, error: (e as Error).message })
  }
  return json(404, { ok: false, error: 'not_found' })
}

export async function POST(request: Request): Promise<Response> {
  if (!sameOrigin(request)) return json(403, { ok: false, error: 'forbidden' })
  const op = new URL(request.url).searchParams.get('op')

  if (op === 'logout') {
    return json(200, { ok: true }, { 'Set-Cookie': `${COOKIE}=; Path=/api/crm; HttpOnly; Secure; SameSite=Strict; Max-Age=0` })
  }
  if (op === 'login') {
    if (!redisConfig()) return json(503, { ok: false, error: 'storage_not_configured' })
    const body = (await request.json().catch(() => null)) as { credential?: unknown } | null
    if (!body) return json(400, { ok: false, error: 'invalid_json' })
    const credential = str(body.credential, 4096)
    const email = await verifyGoogle(credential)
    if (!email) return json(403, { ok: false, error: 'not_allowed' })
    return json(200, { ok: true, email }, { 'Set-Cookie': await sessionCookie(email) })
  }
  if (op === 'gcheck') {
    const user = await currentUser(request)
    if (!user) return json(401, { ok: false, error: 'unauthorized' })
    const body = (await request.json().catch(() => null)) as { id?: unknown } | null
    const id = str(body?.id, 64)
    if (!/^[a-f0-9-]{8,64}$/.test(id)) return json(400, { ok: false, error: 'invalid_id' })
    try {
      const lead = await getLead(id)
      if (!lead) return json(404, { ok: false, error: 'not_found' })
      const check = await googleCheck(lead)
      lead.gcheck = check
      const c = check as Record<string, unknown>
      const summary = !c.found
        ? 'não encontrada no Google'
        : [
            c.phone_match ? 'telefone confere' : `telefone no Google: ${c.phone || 'não informado'}`,
            c.site_kind === 'own' ? `TEM SITE: ${c.website}` : c.site_kind === 'link' ? `só link (${c.website})` : 'sem site',
            c.rating ? `nota ${c.rating} com ${c.reviews} avaliações` : '',
            c.status && c.status !== 'OPERATIONAL' ? `situação: ${c.status}` : '',
          ]
            .filter(Boolean)
            .join(' · ')
      lead.notes = [...(lead.notes || []), { at: String(c.at), by: user, text: `Conferência automática no Google: ${summary}` }]
      lead.updated_at = String(c.at)
      await redis([['SET', `${KEY_PREFIX}lead:${id}`, JSON.stringify(lead)]])
      return json(200, { ok: true, lead })
    } catch (e) {
      const msg = (e as Error).message
      return json(msg === 'places_not_configured' ? 501 : 502, { ok: false, error: msg })
    }
  }
  if (op === 'import') {
    const user = await currentUser(request)
    if (!user) return json(401, { ok: false, error: 'unauthorized' })
    const body = (await request.json().catch(() => null)) as { items?: unknown } | null
    if (!body || !Array.isArray(body.items)) return json(400, { ok: false, error: 'invalid_json' })
    if (body.items.length === 0 || body.items.length > MAX_IMPORT) return json(422, { ok: false, error: 'too_many' })
    try {
      return json(200, { ok: true, ...(await importProspects(body.items, user)) })
    } catch (e) {
      return json(503, { ok: false, error: (e as Error).message })
    }
  }
  return json(404, { ok: false, error: 'not_found' })
}

export async function PATCH(request: Request): Promise<Response> {
  if (!sameOrigin(request)) return json(403, { ok: false, error: 'forbidden' })
  const user = await currentUser(request)
  if (!user) return json(401, { ok: false, error: 'unauthorized' })

  let input: Record<string, unknown>
  try {
    input = (await request.json()) as Record<string, unknown>
  } catch {
    return json(400, { ok: false, error: 'invalid_json' })
  }
  const id = str(input.id, 64)
  if (!/^[a-f0-9-]{8,64}$/.test(id)) return json(400, { ok: false, error: 'invalid_id' })

  try {
    const lead = await getLead(id)
    if (!lead) return json(404, { ok: false, error: 'not_found' })
    const now = new Date().toISOString()
    lead.notes = lead.notes || []

    if (input.status !== undefined) {
      const status = str(input.status, 40)
      if (!(STAGES as readonly string[]).includes(status)) return json(422, { ok: false, error: 'invalid_status' })
      if (status !== lead.status) lead.notes.push({ at: now, by: user, text: `Etapa: ${lead.status} → ${status}` })
      lead.status = status as CrmLead['status']
    }
    if (input.next_action !== undefined) lead.next_action = str(input.next_action, 300)
    if (input.next_action_date !== undefined) {
      const d = str(input.next_action_date, 10)
      if (d && !/^\d{4}-\d{2}-\d{2}$/.test(d)) return json(422, { ok: false, error: 'invalid_date' })
      lead.next_action_date = d
    }
    if (input.lost_reason !== undefined) lead.lost_reason = str(input.lost_reason, 300)
    if (input.verify_status !== undefined) {
      const v = str(input.verify_status, 20)
      if (v && !(VERIFY as readonly string[]).includes(v)) return json(422, { ok: false, error: 'invalid_verify' })
      if (v) {
        lead.verify_status = v
        lead.verified_at = now
        lead.verified_by = user
        lead.notes.push({ at: now, by: user, text: `Conferido no Google: ${VERIFY_LABEL[v]}` })
      } else {
        delete lead.verify_status
        delete lead.verified_at
        delete lead.verified_by
      }
    }
    if (input.deal_value !== undefined) {
      const raw = String(input.deal_value ?? '').trim()
      const v = raw === '' ? 0 : Number(raw)
      if (!Number.isFinite(v) || v < 0 || v > 10_000_000) return json(422, { ok: false, error: 'invalid_value' })
      if (v) lead.deal_value = Math.round(v * 100) / 100
      else delete lead.deal_value
    }
    const note = str(input.note, 2000)
    if (note) lead.notes.push({ at: now, by: user, text: note })
    lead.updated_at = now

    await redis([['SET', `${KEY_PREFIX}lead:${id}`, JSON.stringify(lead)]])
    return json(200, { ok: true, lead })
  } catch (e) {
    return json(503, { ok: false, error: (e as Error).message })
  }
}

export async function DELETE(request: Request): Promise<Response> {
  if (!sameOrigin(request)) return json(403, { ok: false, error: 'forbidden' })
  const user = await currentUser(request)
  if (!user) return json(401, { ok: false, error: 'unauthorized' })
  const id = new URL(request.url).searchParams.get('id') || ''
  if (!/^[a-f0-9-]{8,64}$/.test(id)) return json(400, { ok: false, error: 'invalid_id' })
  try {
    await redis([
      ['DEL', `${KEY_PREFIX}lead:${id}`],
      ['ZREM', `${KEY_PREFIX}leads`, id],
    ])
    return json(200, { ok: true })
  } catch (e) {
    return json(503, { ok: false, error: (e as Error).message })
  }
}
