// English page (/en): offer for companies outside Brazil. Focus on remote-friendly work
// (software, AI agents, automation, websites). Same rule as the Portuguese site: no invented
// metrics, clients or results. KEEP THE FORM OPTIONS IN SYNC WITH api/lead.ts (INTL_*).
import type { Faq } from './site'

export const EN_SERVICES = [
  {
    id: 'software',
    title: 'Custom software & web apps',
    desc: 'Portals, dashboards, internal tools and SaaS products, from data model to deployment, built with React, TypeScript, Node.js and Postgres.',
  },
  {
    id: 'ai',
    title: 'AI agents',
    desc: 'Assistants that answer customers, qualify leads and support your team on the web or WhatsApp, connected to your own data and with human approval where it matters.',
  },
  {
    id: 'automation',
    title: 'Automation & integrations',
    desc: 'CRM pipelines, webhooks and API integrations that move data between your tools automatically, so nothing falls through the cracks.',
  },
  {
    id: 'website',
    title: 'Websites & landing pages',
    desc: 'Fast, SEO-ready sites with tracking and lead capture built in, designed to turn visits into conversations.',
  },
] as const

export const EN_SERVICE_OPTIONS = [
  { id: 'software', label: 'Custom software / web app' },
  { id: 'ai', label: 'AI agent' },
  { id: 'automation', label: 'Automation & integrations' },
  { id: 'website', label: 'Website or landing page' },
  { id: 'other', label: 'Something else' },
] as const

export const EN_BUDGET_OPTIONS = [
  { id: 'lt5k', label: 'Under US$ 5k' },
  { id: '5to15k', label: 'US$ 5k – 15k' },
  { id: '15to50k', label: 'US$ 15k – 50k' },
  { id: '50kplus', label: 'US$ 50k+' },
] as const

/** Voogle ecosystem (real client): what was built, no metrics. */
export const EN_CASE = {
  client: 'Grupo Voogle',
  segment: 'Insurance, consulting and credit · Brazil',
  title: 'One client. Five systems. One team.',
  intro:
    'Voogle did not hire five vendors. We built its whole digital ecosystem: the site that brings in customers, the CRM that organizes them, the credit pipeline, the benefits club and the AI agent that answers after hours.',
  products: [
    { name: 'Corporate website', desc: 'SEO-ready site with lead capture and tracking.', url: 'www.voogle.com.br' },
    { name: 'Sales CRM', desc: 'Pipeline, lead distribution and follow-up for the sales team.', url: 'crm.voogle.com.br' },
    { name: 'Credit analysis pipeline', desc: 'Workflow for credit applications, documents and approvals.', url: 'app.voogle.com.br' },
    { name: 'Benefits club', desc: 'Membership site for health and lifestyle benefit cards.', url: 'infinityclub.voogle.com.br' },
    { name: 'AI customer agent', desc: 'Agent that answers and qualifies customers, handing off to a person.', url: 'operator.voogle.com.br' },
  ],
}

export const EN_STEPS = [
  { title: 'Discovery call', desc: '30 minutes, free. We understand the problem, who decides, the deadline and what success looks like.' },
  { title: 'Fixed-scope proposal', desc: 'Scope, timeline and price in writing. No surprises, no open-ended hourly billing.' },
  { title: 'Build in short sprints', desc: 'You see working software every two weeks and steer priorities as we go.' },
  { title: 'Launch & support', desc: 'Deployment, monitoring and documentation, plus ongoing support if you want it.' },
]

export const EN_FAQ: Faq[] = [
  {
    q: 'Where is your team and what time zone do you work in?',
    a: 'We are in Brasília, Brazil (UTC-3, no daylight saving time). That is 1 to 2 hours ahead of US Eastern time and 3 to 4 hours behind most of Europe, so there is a full overlap of working hours for calls.',
  },
  {
    q: 'How do you price projects?',
    a: 'After a free discovery call we send a fixed-scope proposal in US dollars, with timeline and deliverables. Larger projects are split into milestones.',
  },
  {
    q: 'Which technologies do you use?',
    a: 'Mostly React, Next.js, TypeScript, Node.js, Postgres and Supabase, deployed on Vercel, plus the AI model that fits the task. If you already have a stack, we work with it.',
  },
  {
    q: 'Who owns the code?',
    a: 'You do. Code, accounts and documentation are delivered to you at the end of the project, as agreed in the contract.',
  },
  {
    q: 'Can you work with our existing team?',
    a: 'Yes. We can build a full product end to end or join your team for a specific module, integration or AI feature.',
  },
]
