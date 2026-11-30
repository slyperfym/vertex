import { useCallback, useMemo, useState, type ReactNode } from 'react'
import { fill, I18nContext, setActiveLang, type I18n, type Lang } from '@/lib/i18n'
import { ID } from '@/lib/id'

const KEY = 'vertex:lang'

function initialLang(): Lang {
  try {
    const saved = localStorage.getItem(KEY)
    if (saved === 'en' || saved === 'id') return saved
  } catch {
    // storage unavailable: fall through to the browser language
  }
  return typeof navigator !== 'undefined' && navigator.language.toLowerCase().startsWith('id') ? 'id' : 'en'
}

export function I18nProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(() => {
    const first = initialLang()
    setActiveLang(first)
    return first
  })

  const setLang = useCallback((next: Lang) => {
    setActiveLang(next)
    setLangState(next)
    try {
      localStorage.setItem(KEY, next)
    } catch {
      // ignore
    }
    document.documentElement.lang = next
  }, [])

  const value = useMemo<I18n>(
    () => ({ lang, setLang, t: (text, vars) => fill(lang === 'id' ? (ID[text] ?? text) : text, vars) }),
    [lang, setLang],
  )
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>
}
