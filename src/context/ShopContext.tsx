import { createContext, useContext, useEffect, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import { useLocation, useMatch } from 'react-router-dom'
import { DEFAULT_SHOP_ID, setActiveShopId } from '../lib/shop'
import { isValidSlug, shopPath } from '../lib/shopPath'
import { getPageTitle } from '../lib/pageTitle'
import { loadShop, shopToConfig, type Shop, type ShopLookup } from '../lib/shopRecord'
import { loadMenuSnapshot } from '../lib/menuSnapshot'
import { savedShopAccess } from '../lib/savedAccess'
import { shopSubscriptionBySlug, type ShopSubscriptionSnapshot } from '../lib/shopSubscription'
import type { StoreConfig } from '../config/store'
import { useLanguage } from '../lib/language'
import { applyThemeToDocument, DEFAULT_VARS, themeVarsFor, varsToHex } from '../lib/theme'

/** The built-in logo, used by every shop that has not uploaded its own. */
export const BUILT_IN_LOGO = '/store-logo.png'

type ShopState =
  | { status: 'loading'; slug: string }
  | { status: 'ready'; slug: string; shop: Shop; config: StoreConfig }
  | { status: 'missing'; slug: string }
  | { status: 'error'; slug: string }

interface ShopContextValue {
  state: ShopState
  /** The shop's subscription state, or null when the platform has not installed it. */
  subscription: ShopSubscriptionSnapshot | null
  /** False until the subscription answer has come back, so a console never opens on a guess. */
  subscriptionReady: boolean
  retry: () => void
}

const ShopContext = createContext<ShopContextValue | null>(null)

function setMeta(selector: string, attr: string, value: string) {
  document.querySelector(selector)?.setAttribute(attr, value)
}

/** Reads the shop from the URL (/s/<slug>/...), loads its record, and sets the page title and meta tags. */
export function ShopProvider({ children }: { children: ReactNode }) {
  const { pick } = useLanguage()
  const match = useMatch('/s/:slug/*')
  const location = useLocation()
  // The shop board (admin and barista pages) keeps the built-in look on purpose: it is a
  // work tool, and theming it would double the work for no benefit to the shop.
  const boardRoute = /\/(admin|barista)(\/|$)/.test(location.pathname)
  // The platform's own pages - login, the dashboard, the shop list, and the public terms,
  // privacy and refund pages - are not a shop. They keep the platform's title, description
  // and palette instead of the default shop's.
  const platformRoute = /^\/(login|platform|shops|create-shop|change-password|staff-activation|terms|privacy|refunds)(\/|$)/.test(location.pathname)
  const urlSlug = match?.params.slug
  // Old paths (/, /order, /barista, ...) belong to the original shop and are redirected by the router.
  const slug = urlSlug ?? DEFAULT_SHOP_ID
  const [state, setState] = useState<ShopState>({ status: 'loading', slug })
  const [subscription, setSubscription] = useState<ShopSubscriptionSnapshot | null>(null)
  const [subscriptionReady, setSubscriptionReady] = useState(false)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let cancelled = false
    if (!isValidSlug(slug)) {
      setState({ status: 'missing', slug })
      return
    }
    setState({ status: 'loading', slug })
    // Nothing on this path may wait without an end: a call that never answers used to
    // leave the console on «جارٍ التحميل...» forever, with the copy already on the phone
    // never read. Both reads are given an answer here, and a deadline decides if they
    // cannot give one.
    let settled = false
    const deadline = window.setTimeout(() => {
      if (settled || cancelled) return
      settled = true
      setSubscriptionReady(true)
      setState({ status: 'error', slug })
    }, 8000)
    // The shop and its serving decision are two different questions, and only the first one
    // is needed to draw a page. Waiting for both used to hold the console on the deadline
    // when the subscription read could not answer at all, so a phone with the shop's own
    // record already saved showed «تعذر تحميل بيانات المحل» instead of the page it had.
    // The copy on this phone opens the shop at once. The read carries on behind it and
    // replaces the state when it lands; this only decides what the person sees while it
    // is in flight, and it never invents a shop the phone has not seen before.
    // The copy is keyed by shop, not by account, so on a console route it may only open
    // the shell for a login this phone knows is a member of that shop. Without that check
    // a signed-in person opening someone else's shop address saw that shop's name and
    // chrome with «مفيش نت» under it, which reads as a network problem instead of the
    // truth: this account has no access here.
    const consoleRoute = /\/(admin|barista)(\/|$)/.test(window.location.pathname)
    const mayOpenFromCopy = !consoleRoute || Boolean(savedShopAccess(slug))
    const quick = window.setTimeout(() => {
      if (settled || cancelled || !mayOpenFromCopy) return
      const saved = loadMenuSnapshot(slug)?.shop
      if (!saved) return
      settled = true
      window.clearTimeout(deadline)
      setActiveShopId(saved.id)
      rememberShopMark(slug, saved.logo_url)
      setState({ status: 'ready', slug, shop: saved, config: shopToConfig(saved) })
    }, 1200)
    void loadShop(slug)
      .catch((): ShopLookup => ({ status: 'error' }))
      .then((result) => {
        window.clearTimeout(quick)
        if (cancelled) return
        if (settled) {
          // The copy opened the page; the live record takes over as soon as it lands, so a
          // renamed shop or a new logo is not left on the old copy for the whole visit.
          if (result.status === 'found') {
            setActiveShopId(result.shop.id)
            setState({ status: 'ready', slug, shop: result.shop, config: shopToConfig(result.shop) })
          }
          return
        }
        settled = true
        window.clearTimeout(deadline)
        if (result.status === 'found') {
          setActiveShopId(result.shop.id)
          // Kept for the next load's first frame and icon: see rememberShopMark below.
          rememberShopMark(slug, result.shop.logo_url)
          setState({ status: 'ready', slug, shop: result.shop, config: shopToConfig(result.shop) })
        } else {
          setState({ status: result.status, slug })
        }
      })
    // The console waits for this answer before it draws anything, so it may not wait
    // forever: a serving read that never comes back would leave the page on «جارٍ التحميل...»
    // with no end. Past this point the page opens on the last answer it had.
    const readiness = window.setTimeout(() => {
      if (!cancelled) setSubscriptionReady(true)
    }, 5000)
    void shopSubscriptionBySlug(slug)
      .catch(() => null)
      .then((sub) => {
        if (cancelled) return
        window.clearTimeout(readiness)
        setSubscription(sub)
        setSubscriptionReady(true)
      })
    return () => {
      cancelled = true
      window.clearTimeout(deadline)
      window.clearTimeout(quick)
      window.clearTimeout(readiness)
    }
  }, [slug, attempt])

  // The serving decision is read once per shop, but a page can outlive that answer: a guest
  // warms the menu while the shop is serving, loses the connection, and comes back after the
  // shop has been suspended or its plan has run out. The menu itself already reads again on
  // a reconnect and when the tab comes back; this is the same moment for the answer that
  // decides whether there is a menu at all, so a page that is open does not keep showing a
  // shop that has stopped serving. A read that fails leaves the last answer in place, which
  // is what keeps a menu browsable while the phone is genuinely offline.
  useEffect(() => {
    if (!isValidSlug(slug)) return
    let cancelled = false
    const reread = () => {
      void shopSubscriptionBySlug(slug)
        .then((sub) => {
          if (cancelled || !sub) return
          setSubscription(sub)
          setSubscriptionReady(true)
        })
        .catch(() => undefined)
    }
    window.addEventListener('online', reread)
    window.addEventListener('focus', reread)
    return () => {
      cancelled = true
      window.removeEventListener('online', reread)
      window.removeEventListener('focus', reread)
    }
  }, [slug])

  // The shop's palette goes on <html>, so the page background, the modals and the splash
  // inherit it. Leaving a shop - or opening its board - puts the built-in palette back.
  useEffect(() => {
    if (state.status !== 'ready' || boardRoute || platformRoute) {
      applyThemeToDocument(DEFAULT_VARS)
      return
    }
    applyThemeToDocument(themeVarsFor(state.shop.brand_color, state.shop.theme_overrides))
    return () => { applyThemeToDocument(DEFAULT_VARS) }
  }, [state, boardRoute, platformRoute])

  useEffect(() => {
    if (state.status !== 'ready' || platformRoute) return
    const { shop, config } = state
    // A shop without its own English name carries the Arabic one here, so do not repeat it.
    const nameEn = shop.name_en && shop.name_en !== shop.name_ar ? shop.name_en : ''
    const base = nameEn ? `${shop.name_ar} | ${nameEn} - المنيو` : `${shop.name_ar} - المنيو`
    // A console page names itself; the shop keeps its own name behind it.
    const page = getPageTitle()
    const title = page ? `${page} · ${shop.name_ar}` : base
    document.title = title
    // The description follows the language, so an English page carries no Arabic paragraph.
    const description = pick(config.descriptionEn, config.description)
    setMeta('meta[name="description"]', 'content', description)
    setMeta('meta[name="keywords"]', 'content', `${nameEn ? `${nameEn}, ` : ''}${shop.name_ar}, عصائر, منيو`)
    setMeta('meta[property="og:title"]', 'content', title)
    setMeta('meta[property="og:description"]', 'content', description)
    setMeta('link[rel="canonical"]', 'href', `${window.location.origin}${shopPath(shop.id)}`)
    // The tab icon, the home-screen icon and the link preview are the platform's own, so
    // they keep the platform badge declared in index.html. Only the colour follows the shop
    // into the browser bar, where it reads as the shop's accent rather than another logo.
    setMeta('meta[name="theme-color"]', 'content', varsToHex(themeVarsFor(shop.brand_color, shop.theme_overrides).brand))
  }, [state, platformRoute, pick])

  const value = useMemo<ShopContextValue>(
    () => ({ state, subscription, subscriptionReady, retry: () => setAttempt((n) => n + 1) }),
    [state, subscription, subscriptionReady],
  )
  return <ShopContext.Provider value={value}>{children}</ShopContext.Provider>
}

function useShopContext(): ShopContextValue {
  const ctx = useContext(ShopContext)
  if (!ctx) throw new Error('Shop hooks must be used inside ShopProvider')
  return ctx
}

/** The shop's subscription state: active, suspended, or null when the feature is not installed. */
export function useShopSubscription(): ShopSubscriptionSnapshot | null {
  return useShopContext().subscription
}

/** Whether the subscription answer has arrived. A console waits for it before it opens. */
export function useSubscriptionReady(): boolean {
  return useShopContext().subscriptionReady
}

/** Loading / ready / missing / error state of the current shop. */
export function useShopState(): ShopState & { retry: () => void } {
  const { state, retry } = useShopContext()
  return { ...state, retry }
}

/** The current shop record. Only call this under a route that ShopLayout has already gated. */
export function useShop(): Shop {
  const { state } = useShopContext()
  if (state.status !== 'ready') throw new Error('useShop called before the shop was loaded')
  return state.shop
}

/** The shop as the StoreConfig shape the contact, location and invoice components use. */
export function useStoreConfig(): StoreConfig {
  const { state } = useShopContext()
  if (state.status !== 'ready') throw new Error('useStoreConfig called before the shop was loaded')
  return state.config
}

/**
 * The shop's mark is kept where the document can read it before React runs: index.html's boot
 * script draws it on the first frame and uses it for the icon, so a shop with a logo never
 * makes the browser fetch the platform's marks. A shop without one clears the key, which
 * leaves the platform path exactly as it was.
 */
export function rememberShopMark(slug: string, logoUrl: string | null | undefined): void {
  try {
    // Per shop, so a phone that has opened two shops never draws one's mark on the other.
    const key = `jm-shop-mark:${slug}`
    if (logoUrl) localStorage.setItem(key, logoUrl)
    else localStorage.removeItem(key)
    // The old single key is gone: it was the last shop this phone happened to open.
    localStorage.removeItem('jm-shop-mark')
  } catch { /* storage is optional */ }
}

/** The logo to draw for the current shop: its own, or the built-in one. */
export function useShopLogo(): string {
  const { state } = useShopContext()
  return state.status === 'ready' ? state.shop.logo_url || BUILT_IN_LOGO : BUILT_IN_LOGO
}

/** The shop if it is loaded, otherwise null. For components outside the gate, like the splash screen. */
export function useShopIfReady(): Shop | null {
  const { state } = useShopContext()
  return state.status === 'ready' ? state.shop : null
}

/** Builds in-app links for the current shop: const p = useShopPath(); p('barista') -> '/s/alharam/barista'. */
export function useShopPath(): (path?: string) => string {
  const { state } = useShopContext()
  const slug = state.slug
  return useMemo(() => (path = '') => shopPath(slug, path), [slug])
}
