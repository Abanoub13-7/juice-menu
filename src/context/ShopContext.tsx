import { createContext, useContext, useEffect, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import { useMatch } from 'react-router-dom'
import { DEFAULT_SHOP_ID, setActiveShopId } from '../lib/shop'
import { isValidSlug, shopPath } from '../lib/shopPath'
import { loadShop, shopToConfig, type Shop } from '../lib/shopRecord'
import { shopSubscriptionBySlug, type ShopSubscriptionSnapshot } from '../lib/platform'
import type { StoreConfig } from '../config/store'

type ShopState =
  | { status: 'loading'; slug: string }
  | { status: 'ready'; slug: string; shop: Shop; config: StoreConfig }
  | { status: 'missing'; slug: string }
  | { status: 'error'; slug: string }

interface ShopContextValue {
  state: ShopState
  /** The shop's subscription state, or null when the platform has not installed it. */
  subscription: ShopSubscriptionSnapshot | null
  retry: () => void
}

const ShopContext = createContext<ShopContextValue | null>(null)

function setMeta(selector: string, attr: string, value: string) {
  document.querySelector(selector)?.setAttribute(attr, value)
}

/** Reads the shop from the URL (/s/<slug>/...), loads its record, and sets the page title and meta tags. */
export function ShopProvider({ children }: { children: ReactNode }) {
  const match = useMatch('/s/:slug/*')
  const urlSlug = match?.params.slug
  // Old paths (/, /order, /barista, ...) belong to the original shop and are redirected by the router.
  const slug = urlSlug ?? DEFAULT_SHOP_ID
  const [state, setState] = useState<ShopState>({ status: 'loading', slug })
  const [subscription, setSubscription] = useState<ShopSubscriptionSnapshot | null>(null)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let cancelled = false
    if (!isValidSlug(slug)) {
      setState({ status: 'missing', slug })
      return
    }
    setState({ status: 'loading', slug })
    void Promise.all([loadShop(slug), shopSubscriptionBySlug(slug).catch(() => null)]).then(([result, sub]) => {
      if (cancelled) return
      setSubscription(sub)
      if (result.status === 'found') {
        setActiveShopId(result.shop.id)
        setState({ status: 'ready', slug, shop: result.shop, config: shopToConfig(result.shop) })
      } else {
        setState({ status: result.status, slug })
      }
    })
    return () => { cancelled = true }
  }, [slug, attempt])

  useEffect(() => {
    if (state.status !== 'ready') return
    const { shop, config } = state
    // A shop without its own English name carries the Arabic one here, so do not repeat it.
    const nameEn = shop.name_en && shop.name_en !== shop.name_ar ? shop.name_en : ''
    const title = nameEn ? `${shop.name_ar} | ${nameEn} - المنيو` : `${shop.name_ar} - المنيو`
    document.title = title
    setMeta('meta[name="description"]', 'content', config.description)
    setMeta('meta[name="keywords"]', 'content', `${nameEn ? `${nameEn}, ` : ''}${shop.name_ar}, عصائر, منيو`)
    setMeta('meta[property="og:title"]', 'content', title)
    setMeta('meta[property="og:description"]', 'content', config.description)
    setMeta('link[rel="canonical"]', 'href', `${window.location.origin}${shopPath(shop.id)}`)
  }, [state])

  const value = useMemo<ShopContextValue>(() => ({ state, subscription, retry: () => setAttempt((n) => n + 1) }), [state, subscription])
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
