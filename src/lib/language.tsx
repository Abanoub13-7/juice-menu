import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import { STRINGS, type Lang, type StringKey } from '../i18n/strings'

const STORAGE_KEY = 'juice-menu-language'

interface LanguageValue {
  lang: Lang
  setLang: (next: Lang) => void
  /** Holds the screen in one language without changing the person's own choice. */
  lockLanguage: (next: Lang | null) => void
  toggle: () => void
  t: (key: StringKey) => string
  /** Same as t, with {name}-style placeholders filled in. */
  tf: (key: StringKey, values: Record<string, string>) => string
  /** The English value when the menu is in English and one exists, else the Arabic. */
  pick: (en: string | null | undefined, ar: string) => string
  /** Money in the reader's language. */
  money: (amount: number) => string
}

const LanguageContext = createContext<LanguageValue | null>(null)

function storedLanguage(): Lang | null {
  try {
    const value = window.localStorage.getItem(STORAGE_KEY)
    return value === 'ar' || value === 'en' ? value : null
  } catch {
    return null
  }
}

/** First visit follows the phone's own language: Arabic if the device is Arabic, English
 * otherwise. A shop's customers are mostly walk-ins, and a foreign phone is the clearest
 * signal we have that they will want to read it in English. */
function deviceLanguage(): Lang {
  const languages = typeof navigator === 'undefined' ? [] : [navigator.language, ...(navigator.languages ?? [])]
  return languages.some((code) => typeof code === 'string' && code.toLowerCase().startsWith('ar')) ? 'ar' : 'en'
}

export function LanguageProvider({ children }: { children: ReactNode }) {
  const [chosen, setLangState] = useState<Lang>(() => storedLanguage() ?? deviceLanguage())
  // The staff screens are written in Arabic only, so they hold the page in Arabic while
  // they are open. It is a hold, not a choice: the person's own language comes back the
  // moment they leave the console, and nothing about it is written to the phone.
  const [locked, setLocked] = useState<Lang | null>(null)
  const lang = locked ?? chosen

  const setLang = useCallback((next: Lang) => {
    setLocked(null)
    setLangState(next)
    try {
      window.localStorage.setItem(STORAGE_KEY, next)
    } catch {
      // a browser that refuses storage still gets the switch, just not the memory of it
    }
  }, [])

  // The document itself follows the choice, so the layout, the fonts and screen readers all
  // agree with what is on the screen.
  useEffect(() => {
    document.documentElement.lang = lang
    document.documentElement.dir = lang === 'en' ? 'ltr' : 'rtl'
  }, [lang])

  const lockLanguage = useCallback((next: Lang | null) => setLocked(next), [])

  const value = useMemo<LanguageValue>(() => ({
    lang,
    setLang,
    lockLanguage,
    toggle: () => setLang(lang === 'ar' ? 'en' : 'ar'),
    t: (key: StringKey) => STRINGS[key][lang],
    tf: (key: StringKey, values: Record<string, string>) =>
      Object.entries(values).reduce((text, [name, value]) => text.split(`{${name}}`).join(value), STRINGS[key][lang]),
    pick: (en, ar) => (lang === 'en' && en && en.trim() ? en : ar),
    money: (amount: number) => (lang === 'en' ? `${amount} EGP` : `${amount} ج.م`),
  }), [lang, setLang, lockLanguage])

  return <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>
}

export function useLanguage(): LanguageValue {
  const value = useContext(LanguageContext)
  if (!value) throw new Error('useLanguage must be used inside LanguageProvider')
  return value
}
