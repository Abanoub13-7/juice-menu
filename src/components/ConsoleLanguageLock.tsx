import { useEffect } from 'react'
import { useLocation } from 'react-router-dom'
import { useLanguage } from '../lib/language'

/**
 * The staff screens are Arabic: every label, every sentence, every button in the console
 * and on the platform is written in Arabic. Their words that come from the shared strings
 * (the offline line, the loading line) used to follow the phone's language instead, so an
 * English phone showed an English pill under an Arabic offline banner.
 *
 * This holds the page in Arabic while a staff screen is open, and lets the person's own
 * language back the moment they leave it.
 */
export default function ConsoleLanguageLock() {
  const { pathname } = useLocation()
  const { lockLanguage } = useLanguage()
  const staff = /\/s\/[^/]+\/(admin|barista)(\/|$)/.test(pathname) || /^\/platform(\/|$)/.test(pathname) || /^\/account(\/|$)/.test(pathname)
  useEffect(() => {
    lockLanguage(staff ? 'ar' : null)
  }, [staff, lockLanguage])
  useEffect(() => () => lockLanguage(null), [lockLanguage])
  return null
}
