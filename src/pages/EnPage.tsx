import { useState } from 'react'
import { ArrowRight, ArrowUpRight, Bot, Code2, Workflow, LayoutTemplate, CheckCircle2, Mail, MessageCircle, Globe2 } from 'lucide-react'
import PlanoPilotoLines from '../components/PlanoPilotoLines'
import SectionLines from '../components/SectionLines'
import Landmark from '../components/Landmark'
import { FaqSection } from '../components/Sections'
import { LANDMARKS } from '../content/brasilia'
import { SITE, whatsappLink } from '../content/site'
import { EN_SERVICES, EN_SERVICE_OPTIONS, EN_BUDGET_OPTIONS, EN_CASE, EN_STEPS, EN_FAQ } from '../content/en'
import { getAttribution, track } from '../lib/analytics'

// English page for companies outside Brazil (/en). Own header and footer: the Portuguese
// navigation does not make sense here. Leads go to /api/lead with lang "en" (api/lead.ts).

const SERVICE_ICONS = { software: Code2, ai: Bot, automation: Workflow, website: LayoutTemplate }
const WHATSAPP_EN = whatsappLink('Hi! I found Meta Impulso on your website and would like to talk about a project.')

function EnHeader() {
  return (
    <header className="en-header">
      <div className="container en-header-inner">
        <a href="/en" className="en-brand" aria-label="Meta Impulso, home">
          <img src="/logo-96.png" alt="" width={34} height={34} />
          <span>META IMPULSO</span>
        </a>
        <nav className="en-nav" aria-label="Main">
          <a href="#services">Services</a>
          <a href="#work">Work</a>
          <a href="#process">Process</a>
          <a href="#faq">FAQ</a>
        </nav>
        <div className="en-header-actions">
          <a href="/" className="en-lang" hrefLang="pt-BR" lang="pt-BR" onClick={() => track('cta_click', { origin: 'en_switch_pt' })}>
            Português
          </a>
          <a href="#contact" className="btn-v16 btn-v16-primary en-header-cta" onClick={() => track('cta_click', { origin: 'en_header' })}>
            Book a call
          </a>
        </div>
      </div>
    </header>
  )
}

function ContactForm() {
  const [form, setForm] = useState({ userName: '', companyName: '', userEmail: '', userPhone: '', country: '', service_id: '', budget_id: '', message: '' })
  const [consent, setConsent] = useState(false)
  const [honeypot, setHoneypot] = useState('')
  const [status, setStatus] = useState<'idle' | 'sending' | 'sent' | 'failed'>('idle')
  const [error, setError] = useState('')
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => {
    setError('')
    setForm((f) => ({ ...f, [k]: e.target.value }))
  }

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!form.userName.trim() || !form.companyName.trim()) return setError('Please tell us your name and company.')
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.userEmail.trim())) return setError('Please enter a valid email.')
    if (!form.service_id || !form.budget_id) return setError('Please choose what you need and an approximate budget.')
    if (!consent) return setError('Please agree to be contacted about your request.')
    setError('')
    if (honeypot) return setStatus('sent')
    setStatus('sending')
    track('generate_lead', { form: 'en_contact', service: form.service_id, budget: form.budget_id })
    try {
      const res = await fetch('/api/lead', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...form, lang: 'en', consent_lgpd: true, page: window.location.href, ...getAttribution() }),
      })
      setStatus(res.ok ? 'sent' : 'failed')
    } catch {
      setStatus('failed')
    }
  }

  if (status === 'sent') {
    return (
      <div className="en-form en-form-done" role="status">
        <CheckCircle2 size={40} aria-hidden="true" />
        <h3>Thanks, {form.userName.split(' ')[0] || 'we got it'}!</h3>
        <p>We will reply by email within one business day with a few time slots for a 30-minute discovery call.</p>
      </div>
    )
  }

  return (
    <form className="en-form" onSubmit={submit} noValidate>
      <div className="en-form-grid">
        <label>
          <span>Your name</span>
          <input value={form.userName} onChange={set('userName')} autoComplete="name" maxLength={80} required />
        </label>
        <label>
          <span>Company</span>
          <input value={form.companyName} onChange={set('companyName')} autoComplete="organization" maxLength={120} required />
        </label>
        <label>
          <span>Work email</span>
          <input type="email" value={form.userEmail} onChange={set('userEmail')} autoComplete="email" maxLength={120} required />
        </label>
        <label>
          <span>WhatsApp / phone <em>(optional)</em></span>
          <input type="tel" value={form.userPhone} onChange={set('userPhone')} autoComplete="tel" placeholder="+1 555 123 4567" maxLength={30} />
        </label>
        <label>
          <span>What do you need?</span>
          <select value={form.service_id} onChange={set('service_id')} required>
            <option value="">Choose one</option>
            {EN_SERVICE_OPTIONS.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
          </select>
        </label>
        <label>
          <span>Approximate budget</span>
          <select value={form.budget_id} onChange={set('budget_id')} required>
            <option value="">Choose one</option>
            {EN_BUDGET_OPTIONS.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
          </select>
        </label>
        <label>
          <span>Country <em>(optional)</em></span>
          <input value={form.country} onChange={set('country')} autoComplete="country-name" maxLength={60} />
        </label>
        <label className="en-form-wide">
          <span>Tell us about the project <em>(optional)</em></span>
          <textarea value={form.message} onChange={set('message')} rows={4} maxLength={1500} placeholder="What should it do, who will use it, and when do you need it?" />
        </label>
      </div>
      <input className="quiz-hp" tabIndex={-1} autoComplete="off" aria-hidden="true" name="website" value={honeypot} onChange={(e) => setHoneypot(e.target.value)} />
      <label className="en-consent">
        <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
        <span>
          I agree that Meta Impulso may contact me about this request and process my data for that purpose, as described in the{' '}
          <a href="/politica-de-privacidade" target="_blank" rel="noopener noreferrer">privacy policy</a> (in Portuguese).
        </span>
      </label>
      {error && <p className="en-form-error" role="alert">{error}</p>}
      {status === 'failed' && (
        <p className="en-form-error" role="alert">
          Something went wrong sending the form. Please email us at <a href={`mailto:${SITE.email}`}>{SITE.email}</a> or message us on{' '}
          <a href={WHATSAPP_EN} target="_blank" rel="noopener noreferrer">WhatsApp</a>.
        </p>
      )}
      <button type="submit" className="btn-v16 btn-v16-primary" disabled={status === 'sending'}>
        {status === 'sending' ? 'Sending…' : 'Request a discovery call'} <ArrowRight size={18} aria-hidden="true" />
      </button>
    </form>
  )
}

export default function EnPage() {
  return (
    <div className="app en-page">
      <a href="#content" className="skip-link">Skip to content</a>
      <EnHeader />
      <main id="content">
        <section className="hero-cmd">
          <PlanoPilotoLines />
          <div className="container hero-cmd-grid">
            <div className="hero-cmd-copy">
              <span className="eyebrow">Software, AI agents &amp; automation · Brasília, Brazil</span>
              <h1 className="title-lg hero-cmd-title">
                Senior software and AI, <span className="text-gradient">built by one team you can actually reach</span>
              </h1>
              <p className="hero-cmd-sub">
                We design and build custom software, AI agents and automations for companies that want to sell more and work less by hand.
                One team from strategy to deployment, in your time zone and with a fixed-scope proposal.
              </p>
              <div className="en-hero-ctas">
                <a href="#contact" className="btn-v16 btn-v16-primary" onClick={() => track('cta_click', { origin: 'en_hero' })}>
                  Book a free discovery call <ArrowRight size={18} aria-hidden="true" />
                </a>
                <a href="#work" className="btn-v16 btn-v16-secondary">See our work</a>
              </div>
            </div>
            <div className="hero-stage">
              <Landmark item={LANDMARKS.museu} className="hero-landmark" priority />
            </div>
            <ul className="hero-cmd-trust">
              <li><CheckCircle2 size={16} aria-hidden="true" /> 1–2 hours from US Eastern time</li>
              <li><CheckCircle2 size={16} aria-hidden="true" /> Fixed-scope proposals in USD</li>
              <li><CheckCircle2 size={16} aria-hidden="true" /> You own the code</li>
            </ul>
          </div>
        </section>

        <section id="services" className="section-v16">
          <SectionLines variant="arc-tl" />
          <div className="container">
            <div className="section-head">
              <span className="eyebrow">What we build</span>
              <h2 className="title-lg">
                From the first click <span className="text-gradient">to the system that runs your operation</span>
              </h2>
            </div>
            <div className="en-cards">
              {EN_SERVICES.map((s) => {
                const Icon = SERVICE_ICONS[s.id]
                return (
                  <article key={s.id} className="en-card">
                    <Icon size={26} aria-hidden="true" />
                    <h3>{s.title}</h3>
                    <p>{s.desc}</p>
                  </article>
                )
              })}
            </div>
          </div>
        </section>

        <section id="work" className="section-v16 section-tinted">
          <SectionLines variant="axis-l" />
          <div className="container">
            <div className="section-head">
              <span className="eyebrow">Our work · {EN_CASE.client}</span>
              <h2 className="title-lg">
                {EN_CASE.title.split('.')[0]}. <span className="text-gradient">{EN_CASE.title.split('.').slice(1).join('.').trim()}</span>
              </h2>
              <p className="subtitle-main">{EN_CASE.intro}</p>
            </div>
            <ul className="en-work">
              {EN_CASE.products.map((p) => (
                <li key={p.url}>
                  <strong>{p.name}</strong>
                  <span>{p.desc}</span>
                  <a href={`https://${p.url}`} target="_blank" rel="noopener noreferrer">
                    {p.url} <ArrowUpRight size={14} aria-hidden="true" />
                  </a>
                </li>
              ))}
            </ul>
            <p className="en-note">{EN_CASE.segment}. Live systems, in Portuguese.</p>
          </div>
        </section>

        <section id="process" className="section-v16">
          <SectionLines variant="steps" />
          <div className="container">
            <div className="section-head">
              <span className="eyebrow">How we work</span>
              <h2 className="title-lg">
                Clear scope, <span className="text-gradient">working software every two weeks</span>
              </h2>
            </div>
            <ol className="en-steps">
              {EN_STEPS.map((s) => (
                <li key={s.title}>
                  <h3>{s.title}</h3>
                  <p>{s.desc}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <FaqSection faq={EN_FAQ} title="Questions we often get" />

        <section id="contact" className="section-v16 section-tinted">
          <div className="container en-contact">
            <div className="en-contact-copy">
              <span className="eyebrow">Free discovery call</span>
              <h2 className="title-lg">
                Tell us what you want to build. <span className="text-gradient">We reply within one business day.</span>
              </h2>
              <p className="subtitle-main">
                30 minutes to understand the problem and tell you honestly whether we are the right team. If we are, you get a fixed-scope proposal.
              </p>
              <ul className="en-contact-alt">
                <li><Mail size={18} aria-hidden="true" /> <a href={`mailto:${SITE.email}`}>{SITE.email}</a></li>
                <li>
                  <MessageCircle size={18} aria-hidden="true" />{' '}
                  <a href={WHATSAPP_EN} target="_blank" rel="noopener noreferrer" onClick={() => track('whatsapp_click', { origin: 'en_contact' })}>
                    WhatsApp {SITE.phoneDisplay}
                  </a>
                </li>
                <li><Globe2 size={18} aria-hidden="true" /> Brasília, Brazil · Mon–Fri, 9am–6pm (UTC-3)</li>
              </ul>
            </div>
            <ContactForm />
          </div>
        </section>
      </main>

      <footer className="en-footer">
        <div className="container en-footer-inner">
          <span>© {new Date().getFullYear()} Meta Impulso · Software, AI and growth · Brasília, Brazil</span>
          <span className="en-footer-links">
            <a href="/" hrefLang="pt-BR" lang="pt-BR">Versão em português</a>
            <a href="/politica-de-privacidade">Privacy policy (PT)</a>
          </span>
        </div>
      </footer>
    </div>
  )
}
