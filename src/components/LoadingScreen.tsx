import { useEffect, useMemo, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { useShopIfReady } from '../context/ShopContext'
import { loadMenuSnapshot } from '../lib/menuSnapshot'
import { themeStyle, themeVarsFor } from '../lib/theme'

/**
 * The moment before a shop's menu appears.
 *
 * It belongs to the shop, not to the platform: the mark on screen is that shop's own
 * logo, drawn on that shop's own colour, and the name under it is the shop's name. The
 * record this phone last saw for the shop is read before the first paint, so the right
 * logo is there from the first frame instead of appearing after a platform badge.
 *
 * A shop with no logo gets its own initial in a tile rather than somebody else's logo,
 * and a wide wordmark is never stretched: the mark keeps its proportions and shrinks to
 * fit whatever shape it is.
 *
 * It stays up only as long as the shop is still loading - never a fixed pause - with a
 * floor so it reads as a deliberate entrance and a ceiling so a slow network cannot keep
 * a customer staring at it.
 */
const MIN_VISIBLE_MS = 700
const MAX_VISIBLE_MS = 1600
const FADE_MS = 320

function languageNow(): 'ar' | 'en' {
  try {
    return window.localStorage.getItem('juice-menu-language') === 'en' ? 'en' : 'ar'
  } catch {
    return 'ar'
  }
}

/** The shop's own mark, name and progress line, without the overlay or its timers. The
 *  page fallback draws this too, so the first load reads as one screen from the splash
 *  to the menu instead of a branded moment followed by a bare line of text. */
export function ShopMark() {
  const slug = /^\/s\/([^/]+)/.exec(typeof window === 'undefined' ? '' : window.location.pathname)?.[1] ?? null
  const cached = slug ? loadMenuSnapshot(slug)?.shop ?? null : null
  const lang = languageNow()
  const vars = useMemo(
    () => themeStyle(themeVarsFor(cached?.brand_color, cached?.theme_overrides ?? undefined)),
    [cached?.brand_color, cached?.theme_overrides],
  )
  const name = cached ? (lang === 'en' ? cached.name_en || cached.name_ar : cached.name_ar) : ''
  const initial = name.trim().charAt(0)
  const logo = cached?.logo_url || null
  return (
    <div className="brand-splash__content" style={vars}>
      {logo ? (
        // The logo he uploaded has no background, so it is drawn as it is: nothing behind
        // it, no border, no fill. A box around it would be a second frame he did not ask for.
        <div className="brand-splash__mark brand-splash__mark--bare">
          <span className="brand-splash__halo" aria-hidden="true" />
          <img src={logo} alt="" className="brand-splash__logo" fetchPriority="high" />
        </div>
      ) : (
        <div className="brand-splash__mark">
          <span className="brand-splash__halo" aria-hidden="true" />
          <span className="brand-splash__ring" aria-hidden="true" />
          {initial ? (
            <span className="brand-splash__monogram" aria-hidden="true">{initial}</span>
          ) : (
            <span className="brand-splash__bead" aria-hidden="true" />
          )}
        </div>
      )}
      {name && <p className="brand-splash__title">{name}</p>}
      <span className="brand-splash__progress" aria-hidden="true"><span /></span>
    </div>
  )
}

export default function LoadingScreen() {
  const { pathname } = useLocation()
  const ready = useShopIfReady()
  const slug = /^\/s\/([^/]+)/.exec(pathname)?.[1] ?? null
  // The record from the last visit: its logo, colour and name are on screen before the
  // network answers.
  const cached = useMemo(() => (slug ? loadMenuSnapshot(slug)?.shop ?? null : null), [slug])
  const shop = ready ?? cached
  const lang = languageNow()
  const vars = useMemo(
    () => themeStyle(themeVarsFor(shop?.brand_color, shop?.theme_overrides ?? undefined)),
    [shop?.brand_color, shop?.theme_overrides],
  )

  const [gone, setGone] = useState(false)
  const [leaving, setLeaving] = useState(false)
  const mountedAt = useMemo(() => Date.now(), [])

  useEffect(() => {
    // Out of the way as soon as the shop is ready; a floor keeps the entrance from
    // flashing, and the ceiling covers a shop that never answers.
    const left = Math.max(0, MIN_VISIBLE_MS - (Date.now() - mountedAt))
    const wait = shop ? left : Math.max(0, MAX_VISIBLE_MS - (Date.now() - mountedAt))
    const fade = window.setTimeout(() => setLeaving(true), wait)
    const hide = window.setTimeout(() => setGone(true), wait + FADE_MS)
    return () => {
      window.clearTimeout(fade)
      window.clearTimeout(hide)
    }
  }, [shop, mountedAt])

  if (gone) return null

  const name = shop ? (lang === 'en' ? shop.name_en || shop.name_ar : shop.name_ar) : ''
  const initial = name.trim().charAt(0)
  const logo = shop?.logo_url || null
  const label = name ? `جارٍ تجهيز منيو ${name}` : 'جارٍ تجهيز المنيو'

  return (
    <div
      className={`brand-splash${leaving ? ' brand-splash--leaving' : ''}`}
      style={vars}
      role="status"
      aria-label={label}
      aria-live="polite"
    >
      <div className="brand-splash__content">
        {logo ? (
          // The logo he uploaded has no background, so it is drawn as it is: nothing behind
          // it, no border, no fill. A box around it would be a second frame he did not ask for.
          <div className="brand-splash__mark brand-splash__mark--bare">
            <span className="brand-splash__halo" aria-hidden="true" />
            <img src={logo} alt="" className="brand-splash__logo" fetchPriority="high" />
          </div>
        ) : (
          <div className="brand-splash__mark">
            <span className="brand-splash__halo" aria-hidden="true" />
            <span className="brand-splash__ring" aria-hidden="true" />
            {initial ? (
              <span className="brand-splash__monogram" aria-hidden="true">{initial}</span>
            ) : (
              <span className="brand-splash__bead" aria-hidden="true" />
            )}
          </div>
        )}
        {name && <p className="brand-splash__title">{name}</p>}
        <span className="brand-splash__progress" aria-hidden="true"><span /></span>
      </div>
    </div>
  )
}
