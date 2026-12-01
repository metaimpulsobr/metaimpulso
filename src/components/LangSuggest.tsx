import { useEffect, useState } from 'react'
import { X } from 'lucide-react'
import { track } from '../lib/analytics'

const KEY = 'mi_lang_suggest_dismissed'

/**
 * Small "Prefer English?" note for visitors whose browser is not in Portuguese.
 * Never redirects: Google crawls from the US, so an automatic redirect would hide the
 * Portuguese pages from search. Client-only (renders nothing on the server), dismissible.
 */
export default function LangSuggest() {
  const [show, setShow] = useState(false)

  useEffect(() => {
    const dismissed = (() => {
      try {
        return localStorage.getItem(KEY) === '1'
      } catch {
        return false
      }
    })()
    const langs = navigator.languages?.length ? navigator.languages : [navigator.language]
    const prefersPortuguese = langs.some((l) => l?.toLowerCase().startsWith('pt'))
    if (!dismissed && !prefersPortuguese) {
      const t = window.setTimeout(() => setShow(true), 1200)
      return () => window.clearTimeout(t)
    }
  }, [])

  if (!show) return null

  const close = () => {
    setShow(false)
    try {
      localStorage.setItem(KEY, '1')
    } catch {
      // private mode: it just shows again next visit
    }
  }

  return (
    <div className="lang-suggest" role="region" aria-label="Language" lang="en">
      <span>Prefer English?</span>
      <a href="/en" hrefLang="en" onClick={() => track('cta_click', { origin: 'lang_suggest' })}>
        See what we build for international companies →
      </a>
      <button type="button" onClick={close} aria-label="Close">
        <X size={16} />
      </button>
    </div>
  )
}
