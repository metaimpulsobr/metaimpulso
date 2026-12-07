import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { DragEvent, ReactNode } from 'react'
import {
  ArrowDown,
  ArrowRightLeft,
  ArrowUp,
  ArrowUpDown,
  BarChart3,
  CalendarClock,
  CalendarDays,
  Check,
  Copy,
  Download,
  ExternalLink,
  Inbox,
  LayoutDashboard,
  LogOut,
  Mail,
  MapPin,
  MessageCircle,
  Phone,
  RefreshCw,
  ScanSearch,
  Search,
  SquareKanban,
  StickyNote,
  Target,
  Trash2,
  TriangleAlert,
  Trophy,
  Upload,
  Users,
  X,
} from 'lucide-react'
import '../crm.css'

// Internal CRM for the site's leads (data and auth live in api/crm.ts).
// Sign-in uses Google Identity Services; only e-mails in CRM_ALLOWED_EMAILS get a session.

const GOOGLE_CLIENT_ID = import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined

interface Note {
  at: string
  by: string
  text: string
}
interface Lead {
  id: string
  created_at: string
  updated_at?: string
  status: string
  lead_priority?: 'alta' | 'media' | 'baixa'
  lead_score?: number
  recommended_plan?: string
  companyName?: string
  userName?: string
  userPhone?: string
  userEmail?: string
  objective?: string
  revenue?: string
  budget?: string
  form_location?: string
  site_url?: string
  raiox_score?: number
  raiox_alertas?: string
  utm_source?: string
  utm_medium?: string
  utm_campaign?: string
  referrer?: string
  landing_page?: string
  next_action?: string
  next_action_date?: string
  lost_reason?: string
  deal_value?: number
  notes?: Note[]
  // prospecção ativa (importada pela tela "Importar lista")
  origin?: 'prospeccao'
  prospect_list?: string
  segment?: string
  region?: string
  uf?: string
  google_rating?: number
  google_reviews?: number
  findings?: string
  prospect_message?: string
  prospect_notes?: string
  source?: string
  verify_status?: 'ok' | 'has_site' | 'mismatch' | 'closed'
  verified_at?: string
  verified_by?: string
  gcheck?: GCheck
}
interface GCheck {
  at: string
  found: boolean
  name?: string
  address?: string
  phone?: string
  phone_match?: boolean
  website?: string
  site_kind?: 'none' | 'link' | 'own'
  rating?: number | null
  reviews?: number | null
  status?: string
  maps_url?: string
}
interface Setup {
  storage: boolean
  google: boolean
  allowlist: boolean
}
type View = 'painel' | 'leads' | 'funil' | 'agenda' | 'desempenho'

const DEFAULT_STAGES = ['Novo', 'Contatado', 'Reunião agendada', 'Reunião realizada', 'Proposta enviada', 'Negociação', 'Ganho', 'Perdido', 'Opt-out']
const CLOSED = ['Ganho', 'Perdido', 'Opt-out']
const PRIORITY_LABEL: Record<string, string> = { alta: 'Alta', media: 'Média', baixa: 'Baixa' }
const PRIORITY_RANK: Record<string, number> = { alta: 0, media: 1, baixa: 2 }
const STAGE_TONE: Record<string, string> = {
  Novo: 'new',
  Contatado: 'progress',
  'Reunião agendada': 'progress',
  'Reunião realizada': 'progress',
  'Proposta enviada': 'hot',
  Negociação: 'hot',
  Ganho: 'won',
  Perdido: 'lost',
  'Opt-out': 'lost',
}
const VIEWS: { id: View; label: string; short?: string; icon: ReactNode }[] = [
  { id: 'painel', label: 'Painel', icon: <LayoutDashboard size={18} /> },
  { id: 'leads', label: 'Leads', icon: <Users size={18} /> },
  { id: 'funil', label: 'Funil', icon: <SquareKanban size={18} /> },
  { id: 'agenda', label: 'Agenda', icon: <CalendarDays size={18} /> },
  { id: 'desempenho', label: 'Desempenho do site', short: 'Site', icon: <BarChart3 size={18} /> },
]

// ---------- helpers ----------
const TZ = 'America/Sao_Paulo'
const today = () => new Date().toLocaleDateString('sv-SE', { timeZone: TZ })
const addDays = (n: number) => {
  const d = new Date(`${today()}T12:00:00`)
  d.setDate(d.getDate() + n)
  return d.toISOString().slice(0, 10)
}
const fmtDateTime = (iso: string) =>
  new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit', timeZone: TZ })
const fmtDay = (ymd: string) => {
  if (ymd === today()) return 'Hoje'
  if (ymd === addDays(1)) return 'Amanhã'
  if (ymd === addDays(-1)) return 'Ontem'
  return new Date(`${ymd}T12:00:00`).toLocaleDateString('pt-BR', { day: '2-digit', month: 'short' }).replace('.', '')
}
const ago = (iso: string) => {
  const mins = Math.round((Date.now() - new Date(iso).getTime()) / 60000)
  if (mins < 60) return `há ${Math.max(mins, 1)} min`
  const h = Math.round(mins / 60)
  if (h < 24) return `há ${h} h`
  const d = Math.round(h / 24)
  return d === 1 ? 'ontem' : d < 30 ? `há ${d} dias` : new Date(iso).toLocaleDateString('pt-BR', { timeZone: TZ })
}
const comma = (n: number) => String(n).replace('.', ',')
const brl = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 })
const isClosed = (l: Lead) => CLOSED.includes(l.status)
const dueState = (l: Lead): 'late' | 'today' | 'soon' | '' => {
  if (!l.next_action_date || isClosed(l)) return ''
  const t = today()
  if (l.next_action_date < t) return 'late'
  if (l.next_action_date === t) return 'today'
  return l.next_action_date <= addDays(7) ? 'soon' : ''
}
const isProspect = (l: Lead) => l.origin === 'prospeccao'
/** Second line under the company name: contact + goal for site leads, segment + city for prospects. */
const subline = (l: Lead) =>
  isProspect(l) ? [l.segment, l.region].filter(Boolean).join(' · ') : `${l.userName || ''}${l.objective ? ` · ${l.objective}` : ''}`
const sourceOf = (l: Lead) => {
  if (isProspect(l)) return 'Prospecção ativa'
  if (l.utm_source) return l.utm_source
  if (l.referrer) {
    try {
      return new URL(l.referrer).hostname.replace(/^www\./, '')
    } catch {
      return 'Outro site'
    }
  }
  return 'Direto'
}
const initials = (name = '') =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase())
    .join('') || '?'
const waLink = (l: Lead) => {
  const digits = (l.userPhone || '').replace(/\D/g, '')
  const first = l.userName ? `, ${l.userName.split(' ')[0]}` : ''
  const text = encodeURIComponent(
    isProspect(l) && l.prospect_message ? l.prospect_message : `Olá${first}! Aqui é da Meta Impulso. Recebemos o seu diagnóstico pelo site.`,
  )
  return `https://wa.me/${digits.startsWith('55') ? digits : `55${digits}`}?text=${text}`
}
const VERIFY_OPTIONS: { id: NonNullable<Lead['verify_status']>; label: string; tone: string }[] = [
  { id: 'ok', label: 'Confere', tone: 'won' },
  { id: 'has_site', label: 'Já tem site', tone: 'hot' },
  { id: 'mismatch', label: 'Dados diferentes', tone: 'hot' },
  { id: 'closed', label: 'Fechou / não existe', tone: 'lost' },
]
/** Google Maps link: the exact profile after an automatic check, otherwise a search by name + region. */
const googleLink = (l: Lead) =>
  l.gcheck?.maps_url ||
  `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent([l.companyName, (l.region || '').replace(/\//g, ' ')].filter(Boolean).join(' '))}`
const siteHref = (u: string) => (/^https?:\/\//.test(u) ? u : `https://${u}`)
const readView = (): View => {
  try {
    const v = localStorage.getItem('crm-view') as View | null
    return v && VIEWS.some((x) => x.id === v) ? v : 'painel'
  } catch {
    return 'painel'
  }
}

async function api<T>(path: string, init?: RequestInit): Promise<{ status: number; data: T }> {
  const res = await fetch(`/api/crm${path}`, {
    ...init,
    headers: init?.body ? { 'Content-Type': 'application/json' } : undefined,
    credentials: 'same-origin',
  })
  const data = (await res.json().catch(() => ({}))) as T
  return { status: res.status, data }
}

// ---------- small pieces ----------
function Priority({ lead, withScore }: { lead: Lead; withScore?: boolean }) {
  const p = lead.lead_priority || ''
  return (
    <span className={`crm-prio crm-prio-${p || 'none'}`}>
      {PRIORITY_LABEL[p] || 'Sem nota'}
      {withScore && lead.lead_score !== undefined && <b>{lead.lead_score}</b>}
    </span>
  )
}
function StageBadge({ stage }: { stage: string }) {
  return <span className={`crm-stage-badge tone-${STAGE_TONE[stage] || 'progress'}`}>{stage}</span>
}
function Due({ lead, short }: { lead: Lead; short?: boolean }) {
  if (!lead.next_action_date) return short ? null : <span className="crm-muted">Sem próxima ação</span>
  const s = dueState(lead)
  return (
    <span className={`crm-due ${s ? `is-${s}` : ''}`}>
      <CalendarClock size={13} aria-hidden="true" />
      {fmtDay(lead.next_action_date)}
      {s === 'late' && !short && ' · atrasada'}
    </span>
  )
}
function Avatar({ name }: { name?: string }) {
  return <span className="crm-avatar" aria-hidden="true">{initials(name)}</span>
}
function Empty({ icon, title, text }: { icon: ReactNode; title: string; text: string }) {
  return (
    <div className="crm-empty">
      <span className="crm-empty-icon">{icon}</span>
      <strong>{title}</strong>
      <p>{text}</p>
    </div>
  )
}

// ---------- Google sign-in ----------
declare global {
  interface Window {
    google?: {
      accounts: {
        id: {
          initialize: (o: { client_id: string; callback: (r: { credential: string }) => void; ux_mode?: string }) => void
          renderButton: (el: HTMLElement, o: Record<string, unknown>) => void
        }
      }
    }
  }
}

function GoogleButton({ onCredential }: { onCredential: (c: string) => void }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!GOOGLE_CLIENT_ID) return
    const render = () => {
      if (!window.google || !ref.current) return
      window.google.accounts.id.initialize({ client_id: GOOGLE_CLIENT_ID, callback: (r) => onCredential(r.credential) })
      window.google.accounts.id.renderButton(ref.current, { theme: 'outline', size: 'large', text: 'signin_with', shape: 'pill', locale: 'pt-BR', width: 300 })
    }
    if (window.google) return render()
    const s = document.createElement('script')
    s.src = 'https://accounts.google.com/gsi/client'
    s.async = true
    s.onload = render
    document.head.appendChild(s)
  }, [onCredential])
  return <div ref={ref} className="crm-google-btn" />
}

function Login({ setup, error, onCredential }: { setup: Setup | null; error: string; onCredential: (c: string) => void }) {
  const missing = setup
    ? [
        !setup.storage && 'armazenamento (Redis) conectado ao projeto na Vercel',
        !(setup.google && GOOGLE_CLIENT_ID) && 'VITE_GOOGLE_CLIENT_ID (login com Google)',
        !setup.allowlist && 'CRM_ALLOWED_EMAILS (e-mails autorizados)',
      ].filter(Boolean)
    : []
  return (
    <main className="crm-login">
      <section className="crm-login-card">
        <a href="/" className="crm-brand">
          <img src="/logo-96.png" alt="" width={34} height={34} /> Meta Impulso
        </a>
        <div>
          <h1>Entrar no CRM</h1>
          <p>Leads do diagnóstico e do Raio-X, com funil, agenda de próximas ações e histórico de cada conversa.</p>
        </div>
        {missing.length > 0 ? (
          <div className="crm-setup">
            <strong>Falta configurar na Vercel:</strong>
            <ul>{missing.map((m) => <li key={String(m)}>{m}</li>)}</ul>
            <span>Passo a passo em docs/CRM-DO-SITE.md.</span>
          </div>
        ) : (
          <GoogleButton onCredential={onCredential} />
        )}
        {error && <p className="crm-error" role="alert">{error}</p>}
        <small className="crm-login-foot">Acesso restrito à equipe da Meta Impulso.</small>
      </section>
    </main>
  )
}

// ---------- Painel ----------
function computeStats(leads: Lead[]) {
  const now = Date.now()
  const day = 86400000
  const inbound = leads.filter((l) => !isProspect(l))
  const last30 = inbound.filter((l) => now - new Date(l.created_at).getTime() < 30 * day).length
  const prev30 = inbound.filter((l) => {
    const age = now - new Date(l.created_at).getTime()
    return age >= 30 * day && age < 60 * day
  }).length
  const open = leads.filter((l) => !isClosed(l))
  const won = leads.filter((l) => l.status === 'Ganho')
  const lost = leads.filter((l) => l.status === 'Perdido').length
  return {
    last30,
    prev30,
    open: open.length,
    pipeline: open.reduce((s, l) => s + (l.deal_value || 0), 0),
    meetings: leads.filter((l) => l.status === 'Reunião agendada').length,
    won: won.length,
    wonValue: won.reduce((s, l) => s + (l.deal_value || 0), 0),
    conversion: won.length + lost ? Math.round((won.length / (won.length + lost)) * 100) : null,
    late: leads.filter((l) => dueState(l) === 'late').length,
    prospects: leads.filter(isProspect).length,
    prospectsToday: leads.filter((l) => isProspect(l) && l.status === 'Novo' && l.next_action_date && l.next_action_date <= today()).length,
  }
}

function Dashboard({ leads, stages, onOpen, go }: { leads: Lead[]; stages: string[]; onOpen: (id: string) => void; go: (v: View) => void }) {
  const stats = useMemo(() => computeStats(leads), [leads])

  const attention = useMemo(
    () =>
      leads
        .filter((l) => dueState(l) === 'late' || dueState(l) === 'today' || (l.status === 'Novo' && l.lead_priority === 'alta' && !isProspect(l)))
        .sort((a, b) => (a.next_action_date || '0').localeCompare(b.next_action_date || '0'))
        .slice(0, 8),
    [leads],
  )

  const funnel = stages.filter((s) => s !== 'Opt-out').map((s) => {
    const items = leads.filter((l) => l.status === s)
    return { stage: s, n: items.length, value: items.reduce((t, l) => t + (l.deal_value || 0), 0) }
  })
  const maxFunnel = Math.max(1, ...funnel.map((f) => f.n))

  const sources = useMemo(() => {
    const m = new Map<string, number>()
    leads.filter((l) => !isProspect(l)).forEach((l) => m.set(sourceOf(l), (m.get(sourceOf(l)) || 0) + 1))
    return [...m].sort((a, b) => b[1] - a[1]).slice(0, 6)
  }, [leads])
  const maxSource = Math.max(1, ...sources.map(([, n]) => n))
  const recent = leads.filter((l) => !isProspect(l)).slice(0, 6)

  const delta = stats.last30 - stats.prev30
  const kpis: { label: string; value: string; hint: string; icon: ReactNode; tone?: string }[] = [
    { label: 'Leads do site em 30 dias', value: String(stats.last30), hint: stats.prev30 || stats.last30 ? `${delta >= 0 ? '+' : ''}${delta} em relação aos 30 dias anteriores` : 'Ainda sem histórico', icon: <Inbox size={18} /> },
    { label: 'Em andamento', value: String(stats.open), hint: stats.pipeline ? `${brl(stats.pipeline)}/mês em negociação` : 'Preencha o valor estimado nos leads', icon: <Target size={18} /> },
    { label: 'Reuniões agendadas', value: String(stats.meetings), hint: stats.prospects ? `Prospecção: ${stats.prospects} empresas · ${stats.prospectsToday} para contatar até hoje` : 'Leads na etapa Reunião agendada', icon: <CalendarDays size={18} /> },
    { label: 'Ganhos', value: String(stats.won), hint: stats.conversion === null ? 'Conversão aparece após o 1º fechamento' : `Conversão de ${stats.conversion}% dos encerrados${stats.wonValue ? ` · ${brl(stats.wonValue)}/mês` : ''}`, icon: <Trophy size={18} /> },
    { label: 'Ações atrasadas', value: String(stats.late), hint: stats.late ? 'Resolva antes de novos contatos' : 'Tudo em dia', icon: <TriangleAlert size={18} />, tone: stats.late ? 'alert' : '' },
  ]

  return (
    <div className="crm-dash">
      <div className="crm-kpis">
        {kpis.map((k) => (
          <div key={k.label} className={`crm-kpi ${k.tone ? `is-${k.tone}` : ''}`}>
            <span className="crm-kpi-icon">{k.icon}</span>
            <span className="crm-kpi-label">{k.label}</span>
            <strong>{k.value}</strong>
            <span className="crm-kpi-hint">{k.hint}</span>
          </div>
        ))}
      </div>

      <div className="crm-dash-grid">
        <section className="crm-card crm-dash-attention">
          <header className="crm-card-head">
            <h2>Precisa de atenção</h2>
            <button type="button" className="crm-link" onClick={() => go('agenda')}>Ver agenda</button>
          </header>
          {attention.length === 0 ? (
            <Empty icon={<Check size={20} />} title="Nada pendente" text="Sem ações atrasadas e sem lead de prioridade alta esperando o primeiro contato." />
          ) : (
            <ul className="crm-mini-list">
              {attention.map((l) => (
                <li key={l.id}>
                  <button type="button" onClick={() => onOpen(l.id)}>
                    <Avatar name={l.companyName} />
                    <span className="crm-mini-main">
                      <strong>{l.companyName}</strong>
                      <span>{l.next_action || (l.status === 'Novo' ? 'Fazer o primeiro contato' : l.status)}</span>
                    </span>
                    {l.next_action_date ? <Due lead={l} short /> : <Priority lead={l} />}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="crm-card">
          <header className="crm-card-head">
            <h2>Funil de vendas</h2>
            <button type="button" className="crm-link" onClick={() => go('funil')}>Abrir funil</button>
          </header>
          <ul className="crm-bars">
            {funnel.map((f) => (
              <li key={f.stage}>
                <span className="crm-bar-label">{f.stage}</span>
                <span className="crm-bar-track">
                  <span className={`crm-bar-fill tone-${STAGE_TONE[f.stage]}`} style={{ width: `${(f.n / maxFunnel) * 100}%` }} />
                </span>
                <span className="crm-bar-value">
                  {f.n}
                  {f.value > 0 && <small>{brl(f.value)}</small>}
                </span>
              </li>
            ))}
          </ul>
        </section>

        <section className="crm-card">
          <header className="crm-card-head">
            <h2>De onde vêm os leads</h2>
          </header>
          {sources.length === 0 ? (
            <Empty icon={<Inbox size={20} />} title="Sem dados ainda" text="A origem aparece quando os primeiros leads chegarem." />
          ) : (
            <ul className="crm-bars">
              {sources.map(([s, n]) => (
                <li key={s}>
                  <span className="crm-bar-label">{s}</span>
                  <span className="crm-bar-track">
                    <span className="crm-bar-fill tone-progress" style={{ width: `${(n / maxSource) * 100}%` }} />
                  </span>
                  <span className="crm-bar-value">{n}</span>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="crm-card">
          <header className="crm-card-head">
            <h2>Últimos leads do site</h2>
            <button type="button" className="crm-link" onClick={() => go('leads')}>Ver todos</button>
          </header>
          {recent.length === 0 ? (
            <Empty icon={<Inbox size={20} />} title="Nenhum lead ainda" text="Quando alguém concluir o diagnóstico no site, ele aparece aqui." />
          ) : (
            <ul className="crm-mini-list">
              {recent.map((l) => (
                <li key={l.id}>
                  <button type="button" onClick={() => onOpen(l.id)}>
                    <Avatar name={l.companyName} />
                    <span className="crm-mini-main">
                      <strong>{l.companyName}</strong>
                      <span>{l.userName} · {ago(l.created_at)}</span>
                    </span>
                    <Priority lead={l} />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  )
}

// ---------- Leads (table) ----------
type SortKey = 'company' | 'priority' | 'stage' | 'next' | 'value' | 'created'
function LeadsTable({ leads, stages, query, onOpen }: { leads: Lead[]; stages: string[]; query: string; onOpen: (id: string) => void }) {
  const [scope, setScope] = useState<'abertos' | 'todos' | 'Ganho' | 'Perdido'>('abertos')
  const [prio, setPrio] = useState('')
  const [stage, setStage] = useState('')
  const [origin, setOrigin] = useState<'' | 'site' | 'prospeccao'>('')
  const [verify, setVerify] = useState('')
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: 'created', dir: -1 })

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase()
    const list = leads.filter((l) => {
      if (scope === 'abertos' && isClosed(l)) return false
      if ((scope === 'Ganho' || scope === 'Perdido') && l.status !== scope) return false
      if (prio && l.lead_priority !== prio) return false
      if (stage && l.status !== stage) return false
      if (origin && (origin === 'prospeccao') !== isProspect(l)) return false
      if (verify === 'pending' && (!isProspect(l) || l.verify_status)) return false
      if (verify && verify !== 'pending' && l.verify_status !== verify) return false
      if (!q) return true
      return [l.companyName, l.userName, l.userEmail, l.userPhone, l.site_url, l.next_action, l.segment, l.region].some((v) => v?.toLowerCase().includes(q))
    })
    const val = (l: Lead): string | number => {
      switch (sort.key) {
        case 'company':
          return (l.companyName || '').toLowerCase()
        case 'priority':
          return (PRIORITY_RANK[l.lead_priority || ''] ?? 9) * 1000 - (l.lead_score || 0)
        case 'stage':
          return stages.indexOf(l.status)
        case 'next':
          return l.next_action_date || '9999'
        case 'value':
          return l.deal_value || 0
        default:
          return l.created_at
      }
    }
    return [...list].sort((a, b) => {
      const x = val(a)
      const y = val(b)
      return (x < y ? -1 : x > y ? 1 : 0) * sort.dir
    })
  }, [leads, query, scope, prio, stage, origin, verify, sort, stages])

  const counts = {
    abertos: leads.filter((l) => !isClosed(l)).length,
    todos: leads.length,
    Ganho: leads.filter((l) => l.status === 'Ganho').length,
    Perdido: leads.filter((l) => l.status === 'Perdido').length,
  }
  const head = (key: SortKey, label: string, cls = '') => (
    <button
      type="button"
      className={`crm-th ${cls} ${sort.key === key ? 'is-sorted' : ''}`}
      onClick={() => setSort((s) => ({ key, dir: s.key === key ? (s.dir === 1 ? -1 : 1) : key === 'created' || key === 'value' ? -1 : 1 }))}
    >
      {label}
      {sort.key === key ? sort.dir === 1 ? <ArrowUp size={13} /> : <ArrowDown size={13} /> : <ArrowUpDown size={13} className="crm-th-idle" />}
    </button>
  )

  return (
    <div className="crm-card crm-table-card">
      <div className="crm-table-tools">
        <div className="crm-segment" role="tablist" aria-label="Situação">
          {([['abertos', 'Em andamento'], ['todos', 'Todos'], ['Ganho', 'Ganhos'], ['Perdido', 'Perdidos']] as const).map(([k, label]) => (
            <button key={k} type="button" role="tab" aria-selected={scope === k} className={scope === k ? 'is-active' : ''} onClick={() => setScope(k)}>
              {label} <span>{counts[k]}</span>
            </button>
          ))}
        </div>
        <div className="crm-table-filters">
          <select value={stage} onChange={(e) => setStage(e.target.value)} aria-label="Filtrar por etapa">
            <option value="">Todas as etapas</option>
            {stages.map((s) => <option key={s}>{s}</option>)}
          </select>
          <select value={origin} onChange={(e) => setOrigin(e.target.value as typeof origin)} aria-label="Filtrar por entrada">
            <option value="">Site e prospecção</option>
            <option value="site">Só leads do site</option>
            <option value="prospeccao">Só prospecção ativa</option>
          </select>
          <select value={verify} onChange={(e) => setVerify(e.target.value)} aria-label="Filtrar por conferência no Google">
            <option value="">Conferência: todas</option>
            <option value="pending">Ainda não conferidas</option>
            {VERIFY_OPTIONS.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
          </select>
          <select value={prio} onChange={(e) => setPrio(e.target.value)} aria-label="Filtrar por prioridade">
            <option value="">Todas as prioridades</option>
            <option value="alta">Prioridade alta</option>
            <option value="media">Prioridade média</option>
            <option value="baixa">Prioridade baixa</option>
          </select>
        </div>
      </div>

      <div className="crm-table" role="table" aria-label="Leads">
        <div className="crm-tr crm-thead" role="row">
          {head('company', 'Empresa')}
          {head('priority', 'Prioridade')}
          {head('stage', 'Etapa')}
          {head('next', 'Próxima ação')}
          {head('value', 'Valor', 'is-num')}
          <span className="crm-th">Origem</span>
          {head('created', 'Entrou')}
        </div>
        {rows.map((l) => (
          <button type="button" key={l.id} className="crm-tr" role="row" onClick={() => onOpen(l.id)}>
            <span className="crm-td crm-td-company">
              <Avatar name={l.companyName} />
              <span>
                <strong>{l.companyName}</strong>
                <small>
                  {subline(l)}
                  {l.verify_status && <b className={`crm-verify-mini tone-${VERIFY_OPTIONS.find((o) => o.id === l.verify_status)?.tone}`}> · {VERIFY_OPTIONS.find((o) => o.id === l.verify_status)?.label}</b>}
                </small>
              </span>
            </span>
            <span className="crm-td"><Priority lead={l} withScore /></span>
            <span className="crm-td"><StageBadge stage={l.status} /></span>
            <span className="crm-td crm-td-next">
              {l.next_action && <small>{l.next_action}</small>}
              <Due lead={l} />
            </span>
            <span className="crm-td is-num">{l.deal_value ? brl(l.deal_value) : <span className="crm-muted">—</span>}</span>
            <span className="crm-td crm-td-muted">{sourceOf(l)}</span>
            <span className="crm-td crm-td-muted" title={fmtDateTime(l.created_at)}>{ago(l.created_at)}</span>
          </button>
        ))}
        {rows.length === 0 && (
          <Empty
            icon={<Search size={20} />}
            title={leads.length ? 'Nenhum lead com esses filtros' : 'Nenhum lead ainda'}
            text={leads.length ? 'Mude a busca ou os filtros acima.' : 'Quando alguém concluir o diagnóstico no site, ele aparece aqui.'}
          />
        )}
      </div>
    </div>
  )
}

// ---------- Funil (kanban) ----------
function Board({ leads, stages, onOpen, onMove }: { leads: Lead[]; stages: string[]; onOpen: (id: string) => void; onMove: (id: string, stage: string) => void }) {
  const [showClosed, setShowClosed] = useState(false)
  const [over, setOver] = useState('')
  const cols = stages.filter((s) => showClosed || !['Perdido', 'Opt-out'].includes(s))

  const drop = (e: DragEvent, stage: string) => {
    e.preventDefault()
    setOver('')
    const id = e.dataTransfer.getData('text/plain')
    const lead = leads.find((l) => l.id === id)
    if (lead && lead.status !== stage) onMove(id, stage)
  }

  return (
    <div className="crm-board-wrap">
      <div className="crm-board-tools">
        <p className="crm-muted">Arraste os cartões entre as colunas para mudar a etapa.</p>
        <label className="crm-check">
          <input type="checkbox" checked={showClosed} onChange={(e) => setShowClosed(e.target.checked)} /> Mostrar perdidos e opt-out
        </label>
      </div>
      <div className="crm-board">
        {cols.map((s) => {
          const items = leads.filter((l) => l.status === s)
          const total = items.reduce((t, l) => t + (l.deal_value || 0), 0)
          return (
            <section
              key={s}
              className={`crm-col ${over === s ? 'is-over' : ''}`}
              onDragOver={(e) => {
                e.preventDefault()
                setOver(s)
              }}
              onDragLeave={() => setOver((o) => (o === s ? '' : o))}
              onDrop={(e) => drop(e, s)}
              aria-label={s}
            >
              <header className="crm-col-head">
                <span className={`crm-dot tone-${STAGE_TONE[s]}`} aria-hidden="true" />
                <strong>{s}</strong>
                <span className="crm-col-count">{items.length}</span>
                {total > 0 && <small>{brl(total)}</small>}
              </header>
              <div className="crm-col-body">
                {items.map((l) => (
                  <button
                    type="button"
                    key={l.id}
                    className="crm-kcard"
                    draggable
                    onDragStart={(e) => {
                      e.dataTransfer.setData('text/plain', l.id)
                      e.dataTransfer.effectAllowed = 'move'
                    }}
                    onClick={() => onOpen(l.id)}
                  >
                    <span className="crm-kcard-top">
                      <strong>{l.companyName}</strong>
                      <Priority lead={l} />
                    </span>
                    <span className="crm-kcard-sub">{subline(l)}</span>
                    {l.next_action && <span className="crm-kcard-next">{l.next_action}</span>}
                    <span className="crm-kcard-foot">
                      <Due lead={l} short />
                      {l.deal_value ? <span className="crm-kcard-value">{brl(l.deal_value)}</span> : null}
                      <span className="crm-kcard-age">{ago(l.created_at)}</span>
                    </span>
                  </button>
                ))}
                {items.length === 0 && <p className="crm-col-empty">Solte um cartão aqui</p>}
              </div>
            </section>
          )
        })}
      </div>
    </div>
  )
}

// ---------- Agenda ----------
function Agenda({ leads, onOpen }: { leads: Lead[]; onOpen: (id: string) => void }) {
  const open = leads.filter((l) => !isClosed(l))
  const t = today()
  const week = addDays(7)
  const groups: { title: string; tone: string; items: Lead[] }[] = [
    { title: 'Atrasadas', tone: 'late', items: open.filter((l) => l.next_action_date && l.next_action_date < t) },
    { title: 'Hoje', tone: 'today', items: open.filter((l) => l.next_action_date === t) },
    { title: 'Próximos 7 dias', tone: 'soon', items: open.filter((l) => l.next_action_date && l.next_action_date > t && l.next_action_date <= week) },
    { title: 'Mais adiante', tone: '', items: open.filter((l) => l.next_action_date && l.next_action_date > week) },
    { title: 'Sem próxima ação definida', tone: 'none', items: open.filter((l) => !l.next_action_date) },
  ]
  groups.forEach((g) => g.items.sort((a, b) => (a.next_action_date || '').localeCompare(b.next_action_date || '') || (PRIORITY_RANK[a.lead_priority || ''] ?? 9) - (PRIORITY_RANK[b.lead_priority || ''] ?? 9)))

  if (open.length === 0) return <div className="crm-card"><Empty icon={<CalendarDays size={20} />} title="Agenda vazia" text="Não há leads em andamento." /></div>

  return (
    <div className="crm-agenda">
      {groups.filter((g) => g.items.length).map((g) => (
        <section key={g.title} className={`crm-card crm-agenda-group ${g.tone ? `is-${g.tone}` : ''}`}>
          <header className="crm-card-head">
            <h2>{g.title} <span className="crm-count">{g.items.length}</span></h2>
          </header>
          <ul className="crm-agenda-list">
            {g.items.map((l) => (
              <li key={l.id}>
                <span className="crm-agenda-date">{l.next_action_date ? fmtDay(l.next_action_date) : '—'}</span>
                <button type="button" className="crm-agenda-main" onClick={() => onOpen(l.id)}>
                  <strong>{l.next_action || (l.status === 'Novo' ? 'Fazer o primeiro contato' : 'Definir a próxima ação')}</strong>
                  <span>{[l.companyName, isProspect(l) ? l.region : l.userName, l.status].filter(Boolean).join(' · ')}</span>
                </button>
                <Priority lead={l} />
                {isProspect(l) && (
                  <a className="crm-icon-btn" href={googleLink(l)} target="_blank" rel="noopener noreferrer" aria-label={`${l.companyName} no Google`} title="Conferir no Google">
                    <MapPin size={17} />
                  </a>
                )}
                {l.userPhone && (
                  <a className="crm-icon-btn" href={waLink(l)} target="_blank" rel="noopener noreferrer" aria-label={`WhatsApp de ${l.companyName}`} title="Abrir WhatsApp">
                    <MessageCircle size={17} />
                  </a>
                )}
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  )
}

// ---------- lead drawer ----------
function LeadDrawer({
  lead,
  stages,
  onSave,
  onDelete,
  onClose,
  places,
  onCheck,
}: {
  lead: Lead
  stages: string[]
  onSave: (patch: Record<string, string>) => Promise<boolean>
  onDelete: () => void
  onClose: () => void
  places: boolean
  onCheck: () => Promise<void>
}) {
  const [tab, setTab] = useState<'atividade' | 'detalhes'>('atividade')
  const [nextAction, setNextAction] = useState(lead.next_action || '')
  const [nextDate, setNextDate] = useState(lead.next_action_date || '')
  const [value, setValue] = useState(lead.deal_value ? String(lead.deal_value) : '')
  const [lostReason, setLostReason] = useState(lead.lost_reason || '')
  const [note, setNote] = useState('')
  const [saving, setSaving] = useState(false)
  const [copied, setCopied] = useState('')
  const [checking, setChecking] = useState(false)
  const prospect = isProspect(lead)
  const gc = lead.gcheck
  const copy = (key: string, text: string) =>
    navigator.clipboard?.writeText(text).then(() => {
      setCopied(key)
      setTimeout(() => setCopied(''), 1500)
    })

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const save = async (patch: Record<string, string>) => {
    setSaving(true)
    const ok = await onSave(patch)
    setSaving(false)
    return ok
  }
  const planDirty =
    nextAction !== (lead.next_action || '') || nextDate !== (lead.next_action_date || '') || value !== (lead.deal_value ? String(lead.deal_value) : '')
  const openStages = stages.filter((s) => !CLOSED.includes(s))
  const currentIdx = openStages.indexOf(lead.status)
  const timeline = [...(lead.notes || [])].reverse()

  const facts: [string, ReactNode][] = prospect
    ? [
        ['Segmento', lead.segment],
        ['Região', lead.region],
        ['Perfil no Google', lead.google_reviews ? `nota ${String(lead.google_rating ?? '').replace('.', ',')} · ${lead.google_reviews} avaliações` : undefined],
        ['Lista', lead.prospect_list],
        ['Fonte do contato', lead.source],
        ['Importado em', fmtDateTime(lead.created_at)],
        ['Última atualização', lead.updated_at ? fmtDateTime(lead.updated_at) : undefined],
      ]
    : [
    ['Objetivo', lead.objective],
    ['Faturamento', lead.revenue],
    ['Orçamento para marketing', lead.budget],
    ['Plano indicado', lead.recommended_plan],
    ['Nota de qualificação', lead.lead_score !== undefined ? `${lead.lead_score}/100` : undefined],
    ['Formulário', lead.form_location === 'home' ? 'Página inicial' : lead.form_location],
    ['Origem', lead.utm_source ? `${lead.utm_source}${lead.utm_medium ? ` / ${lead.utm_medium}` : ''}${lead.utm_campaign ? ` · ${lead.utm_campaign}` : ''}` : lead.referrer || 'Direto'],
    ['Primeira página', lead.landing_page],
    ['Recebido em', fmtDateTime(lead.created_at)],
    ['Última atualização', lead.updated_at ? fmtDateTime(lead.updated_at) : undefined],
  ]

  return (
    <div className="crm-drawer-layer" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <aside className="crm-drawer" role="dialog" aria-modal="true" aria-label={`Lead ${lead.companyName}`}>
        <header className="crm-drawer-head">
          <Avatar name={lead.companyName} />
          <div className="crm-drawer-title">
            <h2>{lead.companyName}</h2>
            <p>{prospect ? [lead.segment, lead.region].filter(Boolean).join(' · ') : `${lead.userName} · recebido ${ago(lead.created_at)}`}</p>
            <div className="crm-drawer-badges">
              <Priority lead={lead} withScore />
              <StageBadge stage={lead.status} />
              {lead.recommended_plan && <span className="crm-plan">Plano {lead.recommended_plan}</span>}
              {prospect && <span className="crm-plan">Prospecção ativa</span>}
            </div>
          </div>
          <button type="button" className="crm-icon-btn" onClick={onClose} aria-label="Fechar (Esc)">
            <X size={20} />
          </button>
        </header>

        <div className="crm-drawer-scroll">
          <div className="crm-quick">
            {lead.userPhone && (
              <a className="crm-btn crm-btn-primary" href={waLink(lead)} target="_blank" rel="noopener noreferrer">
                <MessageCircle size={16} /> WhatsApp
              </a>
            )}
            {lead.userPhone && (
              <a className="crm-btn" href={`tel:+${lead.userPhone.replace(/\D/g, '').replace(/^(?!55)/, '55')}`}>
                <Phone size={16} /> Ligar
              </a>
            )}
            {lead.userEmail && (
              <a className="crm-btn" href={`mailto:${lead.userEmail}`}>
                <Mail size={16} /> E-mail
              </a>
            )}
            {lead.userPhone && (
              <button type="button" className="crm-btn" onClick={() => copy('phone', lead.userPhone || '')}>
                {copied === 'phone' ? <Check size={16} /> : <Copy size={16} />} {copied === 'phone' ? 'Copiado' : lead.userPhone}
              </button>
            )}
          </div>

          {prospect && (
            <section className="crm-sec crm-verify">
              <h3>
                Conferência no Google
                {lead.verify_status && (
                  <span className={`crm-stage-badge tone-${VERIFY_OPTIONS.find((o) => o.id === lead.verify_status)?.tone}`}>
                    {VERIFY_OPTIONS.find((o) => o.id === lead.verify_status)?.label}
                  </span>
                )}
              </h3>
              <div className="crm-verify-actions">
                <a className="crm-btn" href={googleLink(lead)} target="_blank" rel="noopener noreferrer">
                  <MapPin size={15} /> Abrir no Google
                </a>
                {places && (
                  <button
                    type="button"
                    className="crm-btn"
                    disabled={checking}
                    onClick={async () => {
                      setChecking(true)
                      await onCheck()
                      setChecking(false)
                    }}
                  >
                    <ScanSearch size={15} /> {checking ? 'Conferindo…' : gc ? 'Conferir de novo' : 'Conferir automaticamente'}
                  </button>
                )}
              </div>
              {gc && (
                <div className="crm-verify-result">
                  {!gc.found ? (
                    <p>Não encontrei esta empresa no Google pelo nome e região. Abra o link acima e confira à mão.</p>
                  ) : (
                    <dl className="crm-verify-grid">
                      <dt />
                      <dt>No CRM</dt>
                      <dt>No Google hoje</dt>
                      <dd>Nome</dd>
                      <dd>{lead.companyName}</dd>
                      <dd>{gc.name}</dd>
                      <dd>Telefone</dd>
                      <dd>{lead.userPhone}</dd>
                      <dd className={gc.phone_match ? 'is-ok' : 'is-diff'}>{gc.phone || 'não informado'}{gc.phone_match ? ' ✓' : ''}</dd>
                      <dd>Site</dd>
                      <dd>sem site próprio</dd>
                      <dd className={gc.site_kind === 'own' ? 'is-diff' : 'is-ok'}>
                        {gc.site_kind === 'own' ? 'TEM SITE: ' : gc.site_kind === 'link' ? 'só link: ' : 'sem site'}
                        {gc.website && (
                          <a href={gc.website} target="_blank" rel="noopener noreferrer">{gc.website.replace(/^https?:\/\//, '').slice(0, 40)}</a>
                        )}
                      </dd>
                      <dd>Nota</dd>
                      <dd>{lead.google_rating ? `${comma(lead.google_rating)} · ${lead.google_reviews} aval.` : '—'}</dd>
                      <dd className={gc.rating && lead.google_rating && Math.abs(gc.rating - lead.google_rating) >= 0.2 ? 'is-diff' : ''}>
                        {gc.rating ? `${comma(gc.rating)} · ${gc.reviews} aval.` : '—'}
                      </dd>
                      <dd>Endereço</dd>
                      <dd>{lead.region}</dd>
                      <dd>{gc.address}</dd>
                      {gc.status && gc.status !== 'OPERATIONAL' && (
                        <>
                          <dd>Situação</dd>
                          <dd />
                          <dd className="is-diff">{gc.status === 'CLOSED_PERMANENTLY' ? 'Fechada definitivamente' : 'Fechada temporariamente'}</dd>
                        </>
                      )}
                    </dl>
                  )}
                  <small className="crm-muted">Conferido automaticamente {ago(gc.at)}</small>
                </div>
              )}
              <div className="crm-verify-mark">
                <span>Resultado da conferência:</span>
                {VERIFY_OPTIONS.map((o) => (
                  <button
                    key={o.id}
                    type="button"
                    disabled={saving}
                    className={`crm-chip-btn ${lead.verify_status === o.id ? `is-on tone-${o.tone}` : ''}`}
                    onClick={() => save({ verify_status: lead.verify_status === o.id ? '' : o.id })}
                  >
                    {o.label}
                  </button>
                ))}
              </div>
              {lead.verified_at && (
                <small className="crm-muted">
                  Marcado por {lead.verified_by?.split('@')[0]} {ago(lead.verified_at)}
                  {lead.verify_status === 'has_site' ? ' · ajuste a mensagem: a empresa já tem site (proponha melhorias, não um site novo).' : ''}
                </small>
              )}
            </section>
          )}

          {prospect && (
            <section className="crm-sec crm-pitch">
              <h3>Abordagem</h3>
              {lead.findings && <p className="crm-pitch-findings">{lead.findings}</p>}
              {lead.prospect_message && (
                <div className="crm-pitch-msg">
                  <p>{lead.prospect_message}</p>
                  <button type="button" className="crm-btn" onClick={() => copy('msg', lead.prospect_message || '')}>
                    {copied === 'msg' ? <Check size={15} /> : <Copy size={15} />} {copied === 'msg' ? 'Copiada' : 'Copiar mensagem'}
                  </button>
                </div>
              )}
              <p className="crm-pitch-rules">
                O botão WhatsApp abre a conversa com esta mensagem. Confira no Google se a empresa ainda não tem site, revise o texto e envie um por vez.
                Se a pessoa pedir para não receber mais, marque Opt-out na hora.
                {lead.prospect_notes ? ` ${lead.prospect_notes}` : ''}
              </p>
            </section>
          )}

          <section className="crm-sec">
            <h3>Etapa do funil</h3>
            <div className="crm-stepper" role="group" aria-label="Etapa do funil">
              {openStages.map((s, i) => (
                <button
                  key={s}
                  type="button"
                  disabled={saving}
                  className={`${s === lead.status ? 'is-current' : ''} ${currentIdx >= 0 && i < currentIdx ? 'is-done' : ''}`}
                  onClick={() => s !== lead.status && save({ status: s })}
                  aria-pressed={s === lead.status}
                >
                  {s}
                </button>
              ))}
            </div>
            <div className="crm-outcomes">
              <button type="button" disabled={saving} className={`crm-btn crm-btn-won ${lead.status === 'Ganho' ? 'is-on' : ''}`} onClick={() => lead.status !== 'Ganho' && save({ status: 'Ganho' })}>
                <Trophy size={15} /> Ganho
              </button>
              <button type="button" disabled={saving} className={`crm-btn crm-btn-lost ${lead.status === 'Perdido' ? 'is-on' : ''}`} onClick={() => lead.status !== 'Perdido' && save({ status: 'Perdido' })}>
                Perdido
              </button>
              <button type="button" disabled={saving} className={`crm-btn ${lead.status === 'Opt-out' ? 'is-on' : ''}`} onClick={() => lead.status !== 'Opt-out' && save({ status: 'Opt-out' })}>
                Opt-out
              </button>
            </div>
            {lead.status === 'Perdido' && (
              <div className="crm-row-form">
                <input placeholder="Motivo da perda (ex.: preço, momento, sem resposta)" value={lostReason} onChange={(e) => setLostReason(e.target.value)} maxLength={300} />
                <button type="button" className="crm-btn" disabled={saving || lostReason === (lead.lost_reason || '')} onClick={() => save({ lost_reason: lostReason })}>
                  Salvar
                </button>
              </div>
            )}
          </section>

          <section className="crm-sec">
            <h3>Próximo passo</h3>
            <div className="crm-plan-form">
              <label className="crm-field crm-field-wide">
                <span>Próxima ação</span>
                <input placeholder="Ex.: ligar para apresentar o diagnóstico" value={nextAction} onChange={(e) => setNextAction(e.target.value)} maxLength={300} />
              </label>
              <div className="crm-field">
                <label htmlFor="crm-next-date">Data</label>
                <input id="crm-next-date" type="date" value={nextDate} onChange={(e) => setNextDate(e.target.value)} />
                <div className="crm-chips">
                  {([['Hoje', 0], ['Amanhã', 1], ['Em 3 dias', 3], ['Em 1 semana', 7]] as const).map(([label, n]) => (
                    <button key={label} type="button" className={nextDate === addDays(n) ? 'is-active' : ''} onClick={() => setNextDate(addDays(n))}>
                      {label}
                    </button>
                  ))}
                  {nextDate && <button type="button" onClick={() => setNextDate('')}>Limpar data</button>}
                </div>
              </div>
              <label className="crm-field">
                <span>Valor estimado (R$/mês)</span>
                <input inputMode="decimal" placeholder="0" value={value} onChange={(e) => setValue(e.target.value.replace(/[^\d.,]/g, ''))} />
              </label>
            </div>
            <button
              type="button"
              className="crm-btn crm-btn-primary crm-save"
              disabled={saving || !planDirty}
              onClick={() => save({ next_action: nextAction, next_action_date: nextDate, deal_value: value.replace(/\./g, '').replace(',', '.') })}
            >
              Salvar próximo passo
            </button>
          </section>

          <div className="crm-tabs" role="tablist">
            <button type="button" role="tab" aria-selected={tab === 'atividade'} className={tab === 'atividade' ? 'is-active' : ''} onClick={() => setTab('atividade')}>
              Atividade <span>{timeline.length}</span>
            </button>
            <button type="button" role="tab" aria-selected={tab === 'detalhes'} className={tab === 'detalhes' ? 'is-active' : ''} onClick={() => setTab('detalhes')}>
              Detalhes do lead
            </button>
          </div>

          {tab === 'atividade' ? (
            <section className="crm-sec crm-activity">
              <div className="crm-composer">
                <textarea placeholder="Registre a conversa: o que foi falado, objeções, combinados…" value={note} onChange={(e) => setNote(e.target.value)} maxLength={2000} rows={3} />
                <button
                  type="button"
                  className="crm-btn crm-btn-primary"
                  disabled={saving || !note.trim()}
                  onClick={async () => {
                    if (await save({ note })) setNote('')
                  }}
                >
                  Adicionar anotação
                </button>
              </div>
              <ol className="crm-timeline">
                {timeline.map((n, i) => {
                  const isStage = n.text.startsWith('Etapa: ')
                  return (
                    <li key={`${n.at}-${i}`} className={isStage ? 'is-stage' : ''}>
                      <span className="crm-tl-icon">{isStage ? <ArrowRightLeft size={13} /> : <StickyNote size={13} />}</span>
                      <div>
                        <span className="crm-tl-meta">{isStage ? 'Mudança de etapa' : 'Anotação'} · {n.by.split('@')[0]} · {fmtDateTime(n.at)}</span>
                        <p>{isStage ? n.text.replace('Etapa: ', '') : n.text}</p>
                      </div>
                    </li>
                  )
                })}
                <li className="is-origin">
                  <span className="crm-tl-icon"><Inbox size={13} /></span>
                  <div>
                    <span className="crm-tl-meta">{fmtDateTime(lead.created_at)}</span>
                    <p>{prospect ? `Empresa importada da prospecção${lead.prospect_list ? ` (${lead.prospect_list})` : ''}` : 'Lead recebido pelo diagnóstico do site'}</p>
                  </div>
                </li>
              </ol>
            </section>
          ) : (
            <section className="crm-sec">
              {lead.site_url && (
                <div className="crm-raiox">
                  <span className="crm-raiox-head">
                    <ScanSearch size={16} /> Raio-X do site
                    {lead.raiox_score !== undefined && <b>{lead.raiox_score}/100</b>}
                  </span>
                  <a href={siteHref(lead.site_url)} target="_blank" rel="noopener noreferrer">
                    {lead.site_url} <ExternalLink size={13} />
                  </a>
                  {lead.raiox_alertas && <p>Furos encontrados: {lead.raiox_alertas}</p>}
                </div>
              )}
              <dl className="crm-facts">
                {facts.filter(([, v]) => v).map(([k, v]) => (
                  <div key={k}>
                    <dt>{k}</dt>
                    <dd>{v}</dd>
                  </div>
                ))}
                {lead.userEmail && (
                  <div>
                    <dt>E-mail</dt>
                    <dd>{lead.userEmail}</dd>
                  </div>
                )}
              </dl>
            </section>
          )}
        </div>

        <footer className="crm-drawer-foot">
          <button type="button" className="crm-btn crm-btn-danger" onClick={onDelete}>
            <Trash2 size={15} /> {prospect ? 'Excluir empresa (pedido de exclusão, LGPD)' : 'Excluir lead (pedido do titular, LGPD)'}
          </button>
        </footer>
      </aside>
    </div>
  )
}

// ---------- importar lista de prospecção ----------
interface ImportItem {
  company: string
  phone: string
  segment?: string
  region?: string
  uf?: string
  priority?: string
  next_date?: string
  findings?: string
  message?: string
  source?: string
  notes?: string
  rating?: number
  reviews?: number
  list?: string
}
const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim()

/** Minimal CSV reader (quotes, ";" or "," as separator), enough for a sheet saved from Excel or Google Sheets. */
function parseCsv(text: string): string[][] {
  const firstLine = text.slice(0, text.indexOf('\n') >>> 0)
  const sep = (firstLine.match(/;/g) || []).length >= (firstLine.match(/,/g) || []).length ? ';' : ','
  const rows: string[][] = []
  let row: string[] = []
  let cell = ''
  let quoted = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') {
        cell += '"'
        i++
      } else if (c === '"') quoted = false
      else cell += c
    } else if (c === '"') quoted = true
    else if (c === sep) {
      row.push(cell)
      cell = ''
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++
      row.push(cell)
      if (row.some((v) => v.trim())) rows.push(row)
      row = []
      cell = ''
    } else cell += c
  }
  row.push(cell)
  if (row.some((v) => v.trim())) rows.push(row)
  return rows
}

const CSV_FIELDS: [RegExp, keyof ImportItem][] = [
  [/^(empresa|nome)/, 'company'],
  [/^(telefone|whatsapp|celular)/, 'phone'],
  [/^segmento/, 'segment'],
  [/^regiao|^cidade/, 'region'],
  [/^uf$/, 'uf'],
  [/^prioridade/, 'priority'],
  [/^(proximo toque|data)/, 'next_date'],
  [/^achados/, 'findings'],
  [/^mensagem/, 'message'],
  [/^fonte/, 'source'],
  [/^observa/, 'notes'],
]

function itemsFromFile(name: string, text: string, list: string): ImportItem[] {
  const clean = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text
  if (/\.json$/i.test(name) || /^\s*[[{]/.test(clean)) {
    const data = JSON.parse(clean) as ImportItem[] | { items?: ImportItem[] }
    const items = Array.isArray(data) ? data : data.items || []
    return items.map((it) => ({ ...it, list: it.list || list }))
  }
  const [header, ...rows] = parseCsv(clean)
  const cols = header.map((h) => CSV_FIELDS.find(([re]) => re.test(norm(h)))?.[1])
  const ratingCol = header.findIndex((h) => norm(h).startsWith('avaliacoes'))
  return rows.map((r) => {
    const it: Record<string, string | number> = { list }
    cols.forEach((k, i) => k && r[i] !== undefined && (it[k] = r[i].trim()))
    const d = String(it.next_date || '').match(/^(\d{2})\/(\d{2})\/(\d{4})$/)
    if (d) it.next_date = `${d[3]}-${d[2]}-${d[1]}`
    const g = ratingCol >= 0 ? (r[ratingCol] || '').match(/([\d]+[,.]\d)\D+(\d+)/) : null
    if (g) {
      it.rating = Number(g[1].replace(',', '.'))
      it.reviews = Number(g[2])
    }
    return it as unknown as ImportItem
  })
}

function ImportDialog({ onClose, onDone }: { onClose: () => void; onDone: (msg: string) => void }) {
  const [list, setList] = useState('')
  const [items, setItems] = useState<ImportItem[]>([])
  const [fileName, setFileName] = useState('')
  const [error, setError] = useState('')
  const [sending, setSending] = useState(false)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const read = async (file: File) => {
    setError('')
    setFileName(file.name)
    try {
      const parsed = itemsFromFile(file.name, await file.text(), list).filter((it) => it.company && it.phone)
      if (!parsed.length) setError('Não achei empresas com nome e telefone neste arquivo. Confira se a 1ª linha tem os títulos (Empresa, Telefone…).')
      if (parsed.length > 500) setError('Máximo de 500 empresas por vez. Divida o arquivo.')
      setItems(parsed)
    } catch {
      setItems([])
      setError('Não consegui ler o arquivo. Use JSON ou CSV (no Excel: Arquivo → Salvar como → CSV).')
    }
  }

  const send = async () => {
    setSending(true)
    const payload = items.map((it) => ({ ...it, list: it.list || list || 'Prospecção' }))
    const { status, data } = await api<{ created?: number; duplicates?: number; invalid?: number; error?: string }>('?op=import', {
      method: 'POST',
      body: JSON.stringify({ items: payload }),
    })
    setSending(false)
    if (status !== 200) return setError(status === 401 ? 'Sua sessão expirou. Entre de novo.' : 'Não foi possível importar. Tente de novo.')
    const parts = [`${data.created} importada(s)`]
    if (data.duplicates) parts.push(`${data.duplicates} já estavam no CRM (mesmo telefone)`)
    if (data.invalid) parts.push(`${data.invalid} sem nome ou telefone válido`)
    onDone(parts.join(' · '))
  }

  return (
    <div className="crm-drawer-layer crm-modal-layer" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="crm-modal" role="dialog" aria-modal="true" aria-label="Importar lista de prospecção">
        <header className="crm-card-head">
          <h2>Importar lista de prospecção</h2>
          <button type="button" className="crm-icon-btn" onClick={onClose} aria-label="Fechar (Esc)">
            <X size={20} />
          </button>
        </header>
        <p className="crm-muted crm-modal-text">
          Empresas encontradas na prospecção ativa entram na etapa <b>Novo</b>, marcadas como <b>Prospecção ativa</b> (separadas dos leads do site), com a
          próxima ação na data do toque. Telefones que já estão no CRM são ignorados. Use só dados públicos de empresas, com a fonte de cada contato.
        </p>
        <label className="crm-field">
          <span>Nome da lista</span>
          <input placeholder="Ex.: Sem site (Brasil) · dez/2026" value={list} onChange={(e) => setList(e.target.value)} maxLength={80} />
        </label>
        <label className="crm-file">
          <Upload size={18} />
          <span>{fileName || 'Escolher arquivo (.csv ou .json)'}</span>
          <input type="file" accept=".csv,.json,text/csv,application/json" onChange={(e) => e.target.files?.[0] && read(e.target.files[0])} />
        </label>
        <p className="crm-muted crm-modal-text">
          CSV com a 1ª linha de títulos: Empresa, Telefone, Segmento, Região, UF, Prioridade, Próximo toque, Achados, Mensagem 1, Fonte, Observações.
        </p>
        {error && <p className="crm-error crm-modal-error">{error}</p>}
        {items.length > 0 && !error && (
          <div className="crm-import-preview">
            <strong>{items.length} empresas prontas para importar</strong>
            <span>
              {items.slice(0, 3).map((it) => it.company).join(', ')}
              {items.length > 3 ? '…' : ''}
            </span>
          </div>
        )}
        <div className="crm-modal-actions">
          <button type="button" className="crm-btn" onClick={onClose}>Cancelar</button>
          <button type="button" className="crm-btn crm-btn-primary" disabled={sending || !items.length || items.length > 500} onClick={send}>
            {sending ? 'Importando…' : `Importar ${items.length || ''}`}
          </button>
        </div>
      </div>
    </div>
  )
}

// ---------- Desempenho do site ----------
interface Dim {
  name: string
  visitors: number
  pageviews: number
}
interface GRow {
  key: string
  clicks: number
  impressions: number
  ctr: number
  position: number
}
interface Metrics {
  days: number
  generated_at: string
  analytics: {
    configured: boolean
    error?: string
    data?: {
      visitors: number
      pageviews: number
      prevVisitors: number
      prevPageviews: number
      daily: { date: string; visitors: number; pageviews: number }[]
      pages: Dim[]
      referrers: Dim[]
      devices: Dim[]
      countries: Dim[]
      utm: Dim[]
    }
  }
  search: {
    configured: boolean
    error?: string
    data?: {
      clicks: number
      impressions: number
      ctr: number
      position: number
      prev: { clicks: number; impressions: number; ctr: number; position: number }
      daily: { date: string; clicks: number; impressions: number; position: number }[]
      queries: GRow[]
      pages: GRow[]
      range: { start: string; end: string }
    }
  }
}

const num = (n: number) => n.toLocaleString('pt-BR')
function change(cur: number, prev: number, lowerIsBetter = false) {
  if (!prev) return cur ? 'Sem dados do período anterior' : 'Ainda sem dados'
  const diff = cur - prev
  const pct = Math.round((diff / prev) * 100)
  const better = lowerIsBetter ? diff < 0 : diff > 0
  if (diff === 0) return 'Igual ao período anterior'
  return `${diff > 0 ? '+' : ''}${lowerIsBetter ? comma(Math.round(diff * 10) / 10) : `${pct}%`} vs. período anterior${better ? '' : ' (piorou)'}`
}
const DEVICE: Record<string, string> = { mobile: 'Celular', desktop: 'Computador', tablet: 'Tablet' }
const API_ERROR: Record<string, string> = {
  gsc_forbidden: 'A conta de serviço ainda não foi adicionada como usuário no Search Console.',
  gsc_auth_failed: 'A chave da conta de serviço do Google foi recusada. Gere uma nova chave JSON.',
  vercel_401: 'O token da Vercel foi recusado. Gere um novo token.',
  vercel_403: 'O token da Vercel não tem acesso ao time do projeto.',
  vercel_402: 'Este dado exige outro plano da Vercel.',
}

function DimBars({ rows, label = (s: string) => s, metric = 'visitors' }: { rows: Dim[]; label?: (s: string) => string; metric?: 'visitors' | 'pageviews' }) {
  const max = Math.max(1, ...rows.map((r) => r[metric]))
  if (!rows.length) return <p className="crm-muted">Sem dados no período.</p>
  return (
    <ul className="crm-bars">
      {rows.map((r) => (
        <li key={r.name}>
          <span className="crm-bar-label" title={r.name}>{label(r.name)}</span>
          <span className="crm-bar-track">
            <span className="crm-bar-fill tone-progress" style={{ width: `${(r[metric] / max) * 100}%` }} />
          </span>
          <span className="crm-bar-value">{num(r[metric])}</span>
        </li>
      ))}
    </ul>
  )
}

function DailyChart({ points, label }: { points: { date: string; value: number }[]; label: string }) {
  const max = Math.max(1, ...points.map((p) => p.value))
  if (!points.length) return <p className="crm-muted">Sem dados no período.</p>
  return (
    <div className="crm-daily" role="img" aria-label={`${label} por dia`}>
      {points.map((p) => (
        <span key={p.date} className="crm-daily-col" title={`${new Date(`${p.date}T12:00:00`).toLocaleDateString('pt-BR')}: ${num(p.value)} ${label.toLowerCase()}`}>
          <span className="crm-daily-bar" style={{ height: `${(p.value / max) * 100}%` }} />
        </span>
      ))}
      <span className="crm-daily-axis">
        <span>{new Date(`${points[0].date}T12:00:00`).toLocaleDateString('pt-BR', { day: '2-digit', month: 'short' })}</span>
        <span>máx. {num(max)}</span>
        <span>{new Date(`${points[points.length - 1].date}T12:00:00`).toLocaleDateString('pt-BR', { day: '2-digit', month: 'short' })}</span>
      </span>
    </div>
  )
}

function SetupCard({ title, steps }: { title: string; steps: string[] }) {
  return (
    <section className="crm-card crm-metrics-setup">
      <h2>{title}</h2>
      <ol>
        {steps.map((s) => <li key={s}>{s}</li>)}
      </ol>
      <p className="crm-muted">Passo a passo completo em docs/CRM-DO-SITE.md, seção "Desempenho do site".</p>
    </section>
  )
}

function SiteMetrics({ leads }: { leads: Lead[] }) {
  const [req, setReq] = useState<{ days: 7 | 28 | 90; fresh: boolean; n: number }>({ days: 28, fresh: false, n: 0 })
  const [m, setM] = useState<Metrics | null>(null)
  const [loading, setLoading] = useState(true)
  const [failed, setFailed] = useState(false)
  const days = req.days

  useEffect(() => {
    let alive = true
    api<Metrics & { ok?: boolean }>(`?op=metrics&days=${req.days}${req.fresh ? '&fresh=1' : ''}`).then(({ status, data }) => {
      if (!alive) return
      setLoading(false)
      setFailed(status !== 200)
      if (status === 200) setM(data)
    })
    return () => {
      alive = false
    }
  }, [req])
  const load = (d: 7 | 28 | 90, fresh = false) => {
    setLoading(true)
    setReq((r) => ({ days: d, fresh, n: r.n + 1 }))
  }

  const a = m?.analytics.data
  const g = m?.search.data
  const since = m ? Date.parse(m.generated_at) - m.days * 86400000 : 0
  const siteLeads = leads.filter((l) => !isProspect(l) && new Date(l.created_at).getTime() >= since).length
  const rate = a?.visitors ? Math.round((siteLeads / a.visitors) * 1000) / 10 : null

  const kpis: { label: string; value: string; hint: string }[] = []
  if (a) {
    kpis.push(
      { label: 'Visitantes', value: num(a.visitors), hint: change(a.visitors, a.prevVisitors) },
      { label: 'Páginas vistas', value: num(a.pageviews), hint: a.visitors ? `${comma(Math.round((a.pageviews / a.visitors) * 10) / 10)} páginas por visitante` : change(a.pageviews, a.prevPageviews) },
      { label: 'Leads do site', value: String(siteLeads), hint: rate === null ? 'Diagnósticos concluídos no período' : `${comma(rate)}% dos visitantes viraram lead` },
    )
  }
  if (g) {
    kpis.push(
      { label: 'Cliques no Google', value: num(g.clicks), hint: change(g.clicks, g.prev.clicks) },
      { label: 'Aparições no Google', value: num(g.impressions), hint: `${comma(g.ctr)}% de cliques (CTR) · ${change(g.impressions, g.prev.impressions)}` },
      { label: 'Posição média', value: g.position ? comma(g.position) : '—', hint: g.prev.position ? change(g.position, g.prev.position, true) : 'Quanto menor, melhor (1 = topo)' },
    )
  }

  return (
    <div className="crm-dash crm-metrics">
      <div className="crm-board-tools">
        <div className="crm-segment" role="tablist" aria-label="Período">
          {([7, 28, 90] as const).map((d) => (
            <button key={d} type="button" role="tab" aria-selected={days === d} className={days === d ? 'is-active' : ''} onClick={() => load(d)}>
              Últimos {d} dias
            </button>
          ))}
        </div>
        <span className="crm-muted crm-metrics-stamp">
          {m && `Atualizado ${ago(m.generated_at)}`}
          <button type="button" className="crm-link" onClick={() => load(days, true)} disabled={loading}>
            {loading ? 'Carregando…' : 'Atualizar agora'}
          </button>
        </span>
      </div>

      {failed && <p className="crm-error">Não foi possível carregar as métricas. Tente de novo em instantes.</p>}
      {!m && loading && <p className="crm-muted">Carregando métricas…</p>}

      {kpis.length > 0 && (
        <div className="crm-kpis crm-kpis-6">
          {kpis.map((k) => (
            <div key={k.label} className="crm-kpi">
              <span className="crm-kpi-label">{k.label}</span>
              <strong>{k.value}</strong>
              <span className="crm-kpi-hint">{k.hint}</span>
            </div>
          ))}
        </div>
      )}

      {m && (
        <div className="crm-dash-grid">
          {/* Visitas (Vercel Web Analytics) */}
          {!m.analytics.configured ? (
            <SetupCard
              title="Visitas: falta ligar o Vercel Analytics"
              steps={[
                'Na Vercel: Account Settings → Tokens → Create Token (escopo: time da Meta Impulso, validade sem expirar ou 1 ano).',
                'No projeto metaimpulso: Settings → Environment Variables → VERCEL_ANALYTICS_TOKEN = o token (Production).',
                'Deployments → Redeploy.',
              ]}
            />
          ) : m.analytics.error ? (
            <section className="crm-card"><p className="crm-error crm-modal-error">Visitas: {API_ERROR[m.analytics.error] || 'erro ao consultar a Vercel. Tente de novo.'}</p></section>
          ) : (
            a && (
              <>
                <section className="crm-card">
                  <header className="crm-card-head"><h2>Visitantes por dia</h2></header>
                  <DailyChart points={a.daily.map((d) => ({ date: d.date, value: d.visitors }))} label="Visitantes" />
                </section>
                <section className="crm-card">
                  <header className="crm-card-head"><h2>Páginas mais vistas</h2></header>
                  <DimBars rows={a.pages} metric="pageviews" />
                </section>
                <section className="crm-card">
                  <header className="crm-card-head"><h2>De onde vêm as visitas</h2></header>
                  <DimBars rows={a.referrers} label={(s) => (s === '(sem informação)' || s === 'Others' ? (s === 'Others' ? 'Outros' : 'Direto ou app') : s.replace(/^www\./, ''))} />
                  {a.utm.length > 0 && (
                    <>
                      <h3 className="crm-metrics-sub">Campanhas (utm_source)</h3>
                      <DimBars rows={a.utm} />
                    </>
                  )}
                </section>
                <section className="crm-card">
                  <header className="crm-card-head"><h2>Aparelho e país</h2></header>
                  <DimBars rows={a.devices} label={(s) => DEVICE[s] || s} />
                  <h3 className="crm-metrics-sub">Países</h3>
                  <DimBars rows={a.countries} label={(s) => (s === 'BR' ? 'Brasil' : s === 'US' ? 'Estados Unidos' : s === 'Others' ? 'Outros' : s)} />
                </section>
              </>
            )
          )}

          {/* Google (Search Console) */}
          {!m.search.configured ? (
            <SetupCard
              title="Posição no Google: falta ligar o Search Console"
              steps={[
                'No Google Cloud (mesmo projeto do login do CRM): ative a "Google Search Console API".',
                'IAM → Contas de serviço → Criar ("crm-search-console") → Chaves → Adicionar chave → JSON.',
                'No Search Console (metaimpulso.com.br): Configurações → Usuários e permissões → Adicionar o e-mail da conta de serviço com permissão Restrita.',
                'Na Vercel: GSC_SERVICE_ACCOUNT_JSON = o conteúdo inteiro do arquivo JSON (Production) → Redeploy.',
              ]}
            />
          ) : m.search.error ? (
            <section className="crm-card"><p className="crm-error crm-modal-error">Google: {API_ERROR[m.search.error] || 'erro ao consultar o Search Console. Tente de novo.'}</p></section>
          ) : (
            g && (
              <>
                <section className="crm-card">
                  <header className="crm-card-head">
                    <h2>Aparições no Google por dia</h2>
                  </header>
                  <DailyChart points={g.daily.map((d) => ({ date: d.date, value: d.impressions }))} label="Aparições" />
                  <p className="crm-muted crm-metrics-note">
                    Dados de {new Date(`${g.range.start}T12:00:00`).toLocaleDateString('pt-BR')} a {new Date(`${g.range.end}T12:00:00`).toLocaleDateString('pt-BR')}. O
                    Google mostra os números com 2 a 3 dias de atraso.
                  </p>
                </section>
                <section className="crm-card">
                  <header className="crm-card-head"><h2>Páginas no Google</h2></header>
                  <GTable rows={g.pages} first="Página" />
                </section>
                <section className="crm-card crm-card-wide">
                  <header className="crm-card-head"><h2>O que as pessoas buscaram</h2></header>
                  <GTable rows={g.queries} first="Busca" />
                </section>
              </>
            )
          )}
        </div>
      )}
    </div>
  )
}

function GTable({ rows, first }: { rows: GRow[]; first: string }) {
  if (!rows.length) return <p className="crm-muted">Ainda sem dados no período. O site aparece aqui conforme o Google mostra as páginas nas buscas.</p>
  return (
    <div className="crm-gtable" role="table">
      <div className="crm-gtr crm-gthead" role="row">
        <span>{first}</span>
        <span>Posição</span>
        <span>Aparições</span>
        <span>Cliques</span>
      </div>
      {rows.map((r) => (
        <div key={r.key} className="crm-gtr" role="row">
          <span title={r.key}>{r.key}</span>
          <span className={r.position <= 10 ? 'is-good' : ''}>{comma(r.position)}</span>
          <span>{num(r.impressions)}</span>
          <span>{num(r.clicks)}</span>
        </div>
      ))}
    </div>
  )
}

// ---------- page ----------
export default function CrmPage() {
  const [user, setUser] = useState<string | null>(null)
  const [setup, setSetup] = useState<Setup | null>(null)
  const [checking, setChecking] = useState(true)
  const [error, setError] = useState('')
  const [leads, setLeads] = useState<Lead[]>([])
  const [stages, setStages] = useState<string[]>(DEFAULT_STAGES)
  const [loading, setLoading] = useState(false)
  const [query, setQuery] = useState('')
  const [view, setViewState] = useState<View>(readView)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [toast, setToast] = useState('')
  const [importOpen, setImportOpen] = useState(false)
  const [places, setPlaces] = useState(false)
  const toastTimer = useRef<number | undefined>(undefined)

  useEffect(() => {
    document.title = 'CRM | Meta Impulso'
  }, [])

  const setView = (v: View) => {
    setViewState(v)
    try {
      localStorage.setItem('crm-view', v)
    } catch {
      /* private mode: just don't remember */
    }
  }
  const notify = (msg: string) => {
    setToast(msg)
    window.clearTimeout(toastTimer.current)
    toastTimer.current = window.setTimeout(() => setToast(''), 2200)
  }

  const loadLeads = useCallback(async () => {
    setLoading(true)
    const { status, data } = await api<{ leads?: Lead[]; stages?: string[]; places?: boolean; error?: string }>('?op=leads')
    setLoading(false)
    if (status === 401) return setUser(null)
    if (status !== 200) return setError('Não foi possível carregar os leads. Tente de novo em instantes.')
    setError('')
    setLeads(data.leads || [])
    setPlaces(Boolean(data.places))
    if (data.stages?.length) setStages(data.stages)
  }, [])

  useEffect(() => {
    api<{ email?: string; setup?: Setup }>('?op=me')
      .then(({ status, data }) => {
        setChecking(false)
        if (status === 200 && data.email) {
          setUser(data.email)
          loadLeads()
        } else setSetup(data.setup || null)
      })
      .catch(() => setChecking(false))
  }, [loadLeads])

  const onCredential = useCallback(
    async (credential: string) => {
      setError('')
      const { status, data } = await api<{ email?: string; error?: string }>('?op=login', { method: 'POST', body: JSON.stringify({ credential }) })
      if (status === 200 && data.email) {
        setUser(data.email)
        loadLeads()
      } else setError(data.error === 'not_allowed' ? 'Esta conta Google não está autorizada a entrar no CRM.' : 'Não foi possível entrar. Tente de novo.')
    },
    [loadLeads],
  )

  const logout = async () => {
    await api('?op=logout', { method: 'POST' })
    setUser(null)
    setLeads([])
    const r = await api<{ setup?: Setup }>('?op=me')
    setSetup(r.data.setup || null)
  }

  const saveLead = async (id: string, patch: Record<string, string>) => {
    const { status, data } = await api<{ lead?: Lead; error?: string }>('', { method: 'PATCH', body: JSON.stringify({ id, ...patch }) })
    if (status === 200 && data.lead) {
      setLeads((ls) => ls.map((l) => (l.id === id ? (data.lead as Lead) : l)))
      notify(patch.status ? `Etapa alterada para ${patch.status}` : patch.note ? 'Anotação adicionada' : patch.verify_status !== undefined ? 'Conferência registrada' : 'Alterações salvas')
      return true
    }
    if (status === 401) setUser(null)
    else setError(data.error === 'invalid_value' ? 'Valor estimado inválido. Use só números, ex.: 2500.' : 'Não foi possível salvar. Tente de novo.')
    return false
  }

  const checkLead = async (id: string) => {
    const { status, data } = await api<{ lead?: Lead; error?: string }>('?op=gcheck', { method: 'POST', body: JSON.stringify({ id }) })
    if (status === 200 && data.lead) {
      setLeads((ls) => ls.map((l) => (l.id === id ? (data.lead as Lead) : l)))
      notify('Conferência no Google concluída')
    } else if (status === 401) setUser(null)
    else setError(data.error === 'places_403' ? 'A chave do Google Places foi recusada. Confira se a Places API (New) está ativa.' : 'Não foi possível conferir no Google agora. Tente de novo.')
  }

  const moveLead = async (id: string, stage: string) => {
    const before = leads
    setLeads((ls) => ls.map((l) => (l.id === id ? { ...l, status: stage } : l)))
    if (!(await saveLead(id, { status: stage }))) setLeads(before)
  }

  const deleteLead = async (lead: Lead) => {
    if (!window.confirm(`Excluir definitivamente o lead de ${lead.companyName}? Use isto quando o titular pedir a exclusão dos dados (LGPD). Não dá para desfazer.`)) return
    const { status } = await api(`?id=${encodeURIComponent(lead.id)}`, { method: 'DELETE' })
    if (status === 200) {
      setLeads((ls) => ls.filter((l) => l.id !== lead.id))
      setSelectedId(null)
      notify('Lead excluído')
    } else setError('Não foi possível excluir. Tente de novo.')
  }

  const searched = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q || view === 'leads') return leads
    return leads.filter((l) => [l.companyName, l.userName, l.userEmail, l.userPhone, l.site_url, l.segment, l.region].some((v) => v?.toLowerCase().includes(q)))
  }, [leads, query, view])

  const late = leads.filter((l) => dueState(l) === 'late').length
  const selected = leads.find((l) => l.id === selectedId) || null
  const closeDrawer = useCallback(() => setSelectedId(null), [])
  const viewMeta = VIEWS.find((v) => v.id === view) as (typeof VIEWS)[number]
  const subtitle: Record<View, string> = {
    painel: 'Resumo da operação comercial',
    leads: `${leads.length} ${leads.length === 1 ? 'lead' : 'leads'} no total`,
    funil: 'Cada coluna é uma etapa da venda',
    agenda: 'Próximas ações combinadas com cada lead',
    desempenho: 'Visitas, comportamento e posição no Google',
  }

  if (checking) return <main className="crm-loading"><span className="crm-loader" aria-hidden="true" /> Carregando o CRM…</main>
  if (!user) return <Login setup={setup} error={error} onCredential={onCredential} />

  return (
    <div className="crm">
      <aside className="crm-side">
        <a href="/" className="crm-brand">
          <img src="/logo-96.png" alt="" width={30} height={30} />
          <span>Meta Impulso</span>
        </a>
        <nav className="crm-nav" aria-label="Seções do CRM">
          {VIEWS.map((v) => (
            <button key={v.id} type="button" className={view === v.id ? 'is-active' : ''} onClick={() => setView(v.id)} aria-current={view === v.id ? 'page' : undefined}>
              {v.icon}
              <span>{v.label}</span>
              {v.id === 'agenda' && late > 0 && <b className="crm-nav-badge" title={`${late} atrasada(s)`}>{late}</b>}
              {v.id === 'leads' && <i className="crm-nav-count">{leads.length}</i>}
            </button>
          ))}
        </nav>
        <div className="crm-side-foot">
          <div className="crm-me">
            <Avatar name={user} />
            <span title={user}>{user}</span>
          </div>
          <button type="button" className="crm-btn crm-btn-ghost" onClick={logout}>
            <LogOut size={15} /> Sair
          </button>
        </div>
      </aside>

      <div className="crm-content">
        <header className="crm-head">
          <div className="crm-head-title">
            <h1>{viewMeta.label}</h1>
            <p>{subtitle[view]}</p>
          </div>
          <div className="crm-head-actions">
            <label className="crm-search">
              <Search size={16} aria-hidden="true" />
              <input placeholder="Buscar empresa, contato, telefone…" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Buscar leads" />
              {query && (
                <button type="button" onClick={() => setQuery('')} aria-label="Limpar busca">
                  <X size={14} />
                </button>
              )}
            </label>
            <button type="button" className="crm-btn crm-btn-icon" onClick={loadLeads} disabled={loading} aria-label="Atualizar" title="Atualizar">
              <RefreshCw size={16} className={loading ? 'crm-spin' : ''} />
            </button>
            <button type="button" className="crm-btn" onClick={() => setImportOpen(true)}>
              <Upload size={16} /> <span className="crm-hide-sm">Importar lista</span>
            </button>
            <a className="crm-btn" href="/api/crm?op=export">
              <Download size={16} /> <span className="crm-hide-sm">Exportar planilha</span>
            </a>
          </div>
        </header>

        {error && (
          <p className="crm-error" role="alert">
            {error}
            <button type="button" onClick={() => setError('')} aria-label="Fechar aviso"><X size={14} /></button>
          </p>
        )}

        <main className="crm-view">
          {view === 'painel' && <Dashboard leads={searched} stages={stages} onOpen={setSelectedId} go={setView} />}
          {view === 'leads' && <LeadsTable leads={leads} stages={stages} query={query} onOpen={setSelectedId} />}
          {view === 'funil' && <Board leads={searched} stages={stages} onOpen={setSelectedId} onMove={moveLead} />}
          {view === 'agenda' && <Agenda leads={searched} onOpen={setSelectedId} />}
          {view === 'desempenho' && <SiteMetrics leads={leads} />}
        </main>
      </div>

      <nav className="crm-tabbar" aria-label="Seções do CRM">
        {VIEWS.map((v) => (
          <button key={v.id} type="button" className={view === v.id ? 'is-active' : ''} onClick={() => setView(v.id)}>
            {v.icon}
            <span>{v.short || v.label}</span>
            {v.id === 'agenda' && late > 0 && <b className="crm-nav-badge">{late}</b>}
          </button>
        ))}
      </nav>

      {selected && (
        <LeadDrawer
          key={selected.id}
          lead={selected}
          stages={stages}
          onSave={(patch) => saveLead(selected.id, patch)}
          onDelete={() => deleteLead(selected)}
          onClose={closeDrawer}
          places={places}
          onCheck={() => checkLead(selected.id)}
        />
      )}

      {importOpen && (
        <ImportDialog
          onClose={() => setImportOpen(false)}
          onDone={(msg) => {
            setImportOpen(false)
            notify(msg)
            loadLeads()
          }}
        />
      )}

      {toast && (
        <div className="crm-toast" role="status">
          <Check size={16} /> {toast}
        </div>
      )}
    </div>
  )
}
