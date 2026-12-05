import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { DragEvent, ReactNode } from 'react'
import {
  ArrowDown,
  ArrowRightLeft,
  ArrowUp,
  ArrowUpDown,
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
}
interface Setup {
  storage: boolean
  google: boolean
  allowlist: boolean
}
type View = 'painel' | 'leads' | 'funil' | 'agenda'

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
const VIEWS: { id: View; label: string; icon: ReactNode }[] = [
  { id: 'painel', label: 'Painel', icon: <LayoutDashboard size={18} /> },
  { id: 'leads', label: 'Leads', icon: <Users size={18} /> },
  { id: 'funil', label: 'Funil', icon: <SquareKanban size={18} /> },
  { id: 'agenda', label: 'Agenda', icon: <CalendarDays size={18} /> },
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
const brl = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 })
const isClosed = (l: Lead) => CLOSED.includes(l.status)
const dueState = (l: Lead): 'late' | 'today' | 'soon' | '' => {
  if (!l.next_action_date || isClosed(l)) return ''
  const t = today()
  if (l.next_action_date < t) return 'late'
  if (l.next_action_date === t) return 'today'
  return l.next_action_date <= addDays(7) ? 'soon' : ''
}
const sourceOf = (l: Lead) => {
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
const waLink = (phone = '', name = '') => {
  const digits = phone.replace(/\D/g, '')
  const text = encodeURIComponent(`Olá${name ? `, ${name.split(' ')[0]}` : ''}! Aqui é da Meta Impulso. Recebemos o seu diagnóstico pelo site.`)
  return `https://wa.me/${digits.startsWith('55') ? digits : `55${digits}`}?text=${text}`
}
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
  const last30 = leads.filter((l) => now - new Date(l.created_at).getTime() < 30 * day).length
  const prev30 = leads.filter((l) => {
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
  }
}

function Dashboard({ leads, stages, onOpen, go }: { leads: Lead[]; stages: string[]; onOpen: (id: string) => void; go: (v: View) => void }) {
  const stats = useMemo(() => computeStats(leads), [leads])

  const attention = useMemo(
    () =>
      leads
        .filter((l) => dueState(l) === 'late' || dueState(l) === 'today' || (l.status === 'Novo' && l.lead_priority === 'alta'))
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
    leads.forEach((l) => m.set(sourceOf(l), (m.get(sourceOf(l)) || 0) + 1))
    return [...m].sort((a, b) => b[1] - a[1]).slice(0, 6)
  }, [leads])
  const maxSource = Math.max(1, ...sources.map(([, n]) => n))

  const delta = stats.last30 - stats.prev30
  const kpis: { label: string; value: string; hint: string; icon: ReactNode; tone?: string }[] = [
    { label: 'Leads nos últimos 30 dias', value: String(stats.last30), hint: stats.prev30 || stats.last30 ? `${delta >= 0 ? '+' : ''}${delta} em relação aos 30 dias anteriores` : 'Ainda sem histórico', icon: <Inbox size={18} /> },
    { label: 'Em andamento', value: String(stats.open), hint: stats.pipeline ? `${brl(stats.pipeline)}/mês em negociação` : 'Preencha o valor estimado nos leads', icon: <Target size={18} /> },
    { label: 'Reuniões agendadas', value: String(stats.meetings), hint: 'Leads na etapa Reunião agendada', icon: <CalendarDays size={18} /> },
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
            <h2>Últimos leads</h2>
            <button type="button" className="crm-link" onClick={() => go('leads')}>Ver todos</button>
          </header>
          {leads.length === 0 ? (
            <Empty icon={<Inbox size={20} />} title="Nenhum lead ainda" text="Quando alguém concluir o diagnóstico no site, ele aparece aqui." />
          ) : (
            <ul className="crm-mini-list">
              {leads.slice(0, 6).map((l) => (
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
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: 'created', dir: -1 })

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase()
    const list = leads.filter((l) => {
      if (scope === 'abertos' && isClosed(l)) return false
      if ((scope === 'Ganho' || scope === 'Perdido') && l.status !== scope) return false
      if (prio && l.lead_priority !== prio) return false
      if (stage && l.status !== stage) return false
      if (!q) return true
      return [l.companyName, l.userName, l.userEmail, l.userPhone, l.site_url, l.next_action].some((v) => v?.toLowerCase().includes(q))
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
  }, [leads, query, scope, prio, stage, sort, stages])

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
          {head('created', 'Recebido')}
        </div>
        {rows.map((l) => (
          <button type="button" key={l.id} className="crm-tr" role="row" onClick={() => onOpen(l.id)}>
            <span className="crm-td crm-td-company">
              <Avatar name={l.companyName} />
              <span>
                <strong>{l.companyName}</strong>
                <small>{l.userName}{l.objective ? ` · ${l.objective}` : ''}</small>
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
                    <span className="crm-kcard-sub">{l.userName}{l.objective ? ` · ${l.objective}` : ''}</span>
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
                  <span>{l.companyName} · {l.userName} · {l.status}</span>
                </button>
                <Priority lead={l} />
                {l.userPhone && (
                  <a className="crm-icon-btn" href={waLink(l.userPhone, l.userName)} target="_blank" rel="noopener noreferrer" aria-label={`WhatsApp de ${l.companyName}`} title="Abrir WhatsApp">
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
}: {
  lead: Lead
  stages: string[]
  onSave: (patch: Record<string, string>) => Promise<boolean>
  onDelete: () => void
  onClose: () => void
}) {
  const [tab, setTab] = useState<'atividade' | 'detalhes'>('atividade')
  const [nextAction, setNextAction] = useState(lead.next_action || '')
  const [nextDate, setNextDate] = useState(lead.next_action_date || '')
  const [value, setValue] = useState(lead.deal_value ? String(lead.deal_value) : '')
  const [lostReason, setLostReason] = useState(lead.lost_reason || '')
  const [note, setNote] = useState('')
  const [saving, setSaving] = useState(false)
  const [copied, setCopied] = useState(false)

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

  const facts: [string, ReactNode][] = [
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
            <p>{lead.userName} · recebido {ago(lead.created_at)}</p>
            <div className="crm-drawer-badges">
              <Priority lead={lead} withScore />
              <StageBadge stage={lead.status} />
              {lead.recommended_plan && <span className="crm-plan">Plano {lead.recommended_plan}</span>}
            </div>
          </div>
          <button type="button" className="crm-icon-btn" onClick={onClose} aria-label="Fechar (Esc)">
            <X size={20} />
          </button>
        </header>

        <div className="crm-drawer-scroll">
          <div className="crm-quick">
            {lead.userPhone && (
              <a className="crm-btn crm-btn-primary" href={waLink(lead.userPhone, lead.userName)} target="_blank" rel="noopener noreferrer">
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
              <button
                type="button"
                className="crm-btn"
                onClick={() => {
                  navigator.clipboard?.writeText(lead.userPhone || '').then(() => {
                    setCopied(true)
                    setTimeout(() => setCopied(false), 1500)
                  })
                }}
              >
                {copied ? <Check size={16} /> : <Copy size={16} />} {copied ? 'Copiado' : lead.userPhone}
              </button>
            )}
          </div>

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
                    <p>Lead recebido pelo diagnóstico do site</p>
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
            <Trash2 size={15} /> Excluir lead (pedido do titular, LGPD)
          </button>
        </footer>
      </aside>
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
    const { status, data } = await api<{ leads?: Lead[]; stages?: string[]; error?: string }>('?op=leads')
    setLoading(false)
    if (status === 401) return setUser(null)
    if (status !== 200) return setError('Não foi possível carregar os leads. Tente de novo em instantes.')
    setError('')
    setLeads(data.leads || [])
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
      notify(patch.status ? `Etapa alterada para ${patch.status}` : patch.note ? 'Anotação adicionada' : 'Alterações salvas')
      return true
    }
    if (status === 401) setUser(null)
    else setError(data.error === 'invalid_value' ? 'Valor estimado inválido. Use só números, ex.: 2500.' : 'Não foi possível salvar. Tente de novo.')
    return false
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
    return leads.filter((l) => [l.companyName, l.userName, l.userEmail, l.userPhone, l.site_url].some((v) => v?.toLowerCase().includes(q)))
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
        </main>
      </div>

      <nav className="crm-tabbar" aria-label="Seções do CRM">
        {VIEWS.map((v) => (
          <button key={v.id} type="button" className={view === v.id ? 'is-active' : ''} onClick={() => setView(v.id)}>
            {v.icon}
            <span>{v.label}</span>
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
