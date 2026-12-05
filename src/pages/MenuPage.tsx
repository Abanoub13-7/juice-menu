import { useEffect, useState } from 'react'
import Header from '../components/Header'
import CategoryNav from '../components/CategoryNav'
import ProductGrid from '../components/ProductGrid'
import Footer from '../components/Footer'
import SearchOverlay from '../components/SearchOverlay'
import CartButton from '../components/CartButton'
import CartDrawer from '../components/CartDrawer'
import StoreInfo from '../components/StoreInfo'
import { useActiveSection } from '../hooks/useActiveSection'
import { useLiveMenu } from '../hooks/useLiveMenu'
import { ArrowDown, Leaf, ClipboardList, Clock3, ChevronLeft } from 'lucide-react'
import { Link } from 'react-router-dom'
import { getStoredCustomerOrders, forgetCustomerOrder, setActiveCustomerOrderToken, type StoredCustomerOrder } from '../lib/customerOrderStorage'
import { getOrderByToken } from '../lib/orders'
import { orderStatusLabel, type OrderStatus } from '../types/order'
import { useShopIfReady, useShopPath, useShopSubscription } from '../context/ShopContext'
import ShopUnavailable from '../components/ShopUnavailable'
import PhotoVeil from '../components/PhotoVeil'
import { useLanguage } from '../lib/language'

export default function MenuPage() {
  const p = useShopPath()
  const subscription = useShopSubscription()
  const shop = useShopIfReady()
  // The shop's own cover when it has one. Without it the built-in photo stays, so a shop
  // that sets nothing looks exactly as before.
  const cover = shop?.cover_url ?? null
  const [searchOpen, setSearchOpen] = useState(false)
  const [cartOpen, setCartOpen] = useState(false)
  const [savedOrders, setSavedOrders] = useState<StoredCustomerOrder[]>([])
  const [orderStatuses, setOrderStatuses] = useState<Record<string, OrderStatus | 'loading' | 'unavailable'>>({})
  const { categories, loading, error } = useLiveMenu()
  const { t, lang } = useLanguage()
  const { activeId, registerSection, scrollToSection } = useActiveSection(categories[0]?.id ?? '')
  useEffect(() => {
    const refreshSavedOrders = () => setSavedOrders(getStoredCustomerOrders())
    refreshSavedOrders()
    window.addEventListener('focus', refreshSavedOrders)
    window.addEventListener('pageshow', refreshSavedOrders)
    return () => {
      window.removeEventListener('focus', refreshSavedOrders)
      window.removeEventListener('pageshow', refreshSavedOrders)
    }
  }, [])

  useEffect(() => {
    let cancelled = false
    async function refreshStatuses() {
      const entries = getStoredCustomerOrders()
      setSavedOrders(entries)
      const statuses: Record<string, OrderStatus | 'loading' | 'unavailable'> = {}
      await Promise.all(entries.map(async (entry) => {
        try {
          const order = await getOrderByToken(entry.token)
          if (order) statuses[entry.token] = order.status
          else { statuses[entry.token] = 'unavailable'; forgetCustomerOrder(entry.token) }
        } catch { statuses[entry.token] = 'unavailable' }
      }))
      if (!cancelled) {
        setOrderStatuses(statuses)
        setSavedOrders(getStoredCustomerOrders())
      }
    }
    if (savedOrders.length) void refreshStatuses()
    else setOrderStatuses({})
    return () => { cancelled = true }
    // savedOrders length is enough to revalidate when entries are restored/removed.
  }, [savedOrders.length])

  const scrollToStoreInfo = () => {
    document.getElementById('store-info')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  // A suspended shop shows a message instead of the menu and the order form. The order
  // itself is refused by the database, so hiding the UI is not what stops it.
  if (subscription?.subscription_status === 'suspended') {
    return <ShopUnavailable nameAr={shop?.name_ar ?? ''} nameEn={shop?.name_en ?? null} phone={shop?.phone ?? null} />
  }

  if (error) {
    return <div className="flex min-h-screen items-center justify-center bg-paper px-6 text-center text-muted">{t('menuError')}</div>
  }

  return (
    <div className="min-h-screen flex flex-col">
      <Header onSearchOpen={() => setSearchOpen(true)} onStoreInfoOpen={scrollToStoreInfo} />
      {categories.length > 0 && <CategoryNav categories={categories} activeId={activeId} onSelect={scrollToSection} />}

      {savedOrders.length > 0 && (
        <section aria-label={t('previousOrdersLabel')} className="mx-auto mt-4 w-full max-w-6xl px-4 sm:px-6">
          <div className="overflow-hidden rounded-2xl border border-line bg-white shadow-sm">
            <div className="flex items-center gap-3 border-b border-paper-92 px-4 py-3">
              <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-brand-94b text-brand-strong"><ClipboardList className="h-5 w-5" /></span>
              <div className="min-w-0 flex-1">
                <h2 className="font-bold text-ink">{t('previousOrders')}</h2>
                <p className="mt-0.5 text-xs text-muted-50">{t('previousOrdersHint')}</p>
              </div>
              <span className="rounded-full bg-paper-95 px-2.5 py-1 text-xs font-bold text-muted">{savedOrders.length}</span>
            </div>
            <div className="divide-y divide-paper-92">
              {savedOrders.map((entry) => {
                const status = orderStatuses[entry.token]
                return (
                  <div key={entry.token} className="flex items-center gap-3 px-4 py-3">
                    <div className="min-w-0 flex-1">
                      <p dir="ltr" className="w-fit font-mono text-sm font-bold text-ink">{entry.displayCode}</p>
                      <p className="mt-1 flex items-center gap-1 text-[11px] text-muted-55"><Clock3 className="h-3 w-3" />{new Date(entry.createdAt).toLocaleString(lang === 'en' ? 'en-GB' : 'ar-EG')}</p>
                      <p className="mt-1 text-xs font-semibold text-brand-strong">{status && status !== 'loading' && status !== 'unavailable' ? orderStatusLabel(status, lang) : status === 'unavailable' ? t('statusUnavailable') : t('statusUpdating')}</p>
                    </div>
                    <Link to={p('order')} state={{ token: entry.token }} onClick={() => setActiveCustomerOrderToken(entry.token)} className="inline-flex shrink-0 items-center gap-1 rounded-full bg-brand px-3 py-2 text-xs font-bold text-on-brand hover:bg-brand-29">{t('followOrder')} <ChevronLeft className="h-4 w-4" /></Link>
                  </div>
                )
              })}
            </div>
          </div>
        </section>
      )}

      {/* One composed block: the shop's own cover sits inside the palette instead of beside it,
          so whatever photo a shop uploads takes the shop's tone and the copy stays readable. */}
      <section className="mx-auto w-full max-w-6xl px-4 pb-2 pt-6 sm:px-6 md:pt-10">
        <div className="overflow-hidden rounded-[28px] bg-hero text-on-hero shadow-[0_18px_45px_var(--brand-glow)]">
          {/* the shop's cover is the top of this card, not a tile beside it. Kept whole and laid
              under the shop's own colour, it belongs to the palette whether it is a photo or a
              logo, and it fades into the copy instead of competing with it. */}
          {cover ? (
            <div className="relative h-32 sm:h-44">
              <img
                src={cover}
                alt={shop?.name_ar ?? ''}
                width="1200"
                height="800"
                className="absolute inset-0 h-full w-full rounded-2xl object-contain object-center"
              />
              <PhotoVeil />
            </div>
          ) : null}
          <div
            className={
              cover
                ? 'px-6 pb-9 pt-1 sm:px-10 sm:pb-11 md:max-w-[70%]'
                : 'grid items-center gap-5 px-6 pb-9 pt-7 sm:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)] sm:gap-10 sm:px-10 sm:pb-12 sm:pt-10'
            }
          >
            {cover ? null : (
              /* A shop with no cover of its own gets the platform art, cut out of its black
                 background and set on a soft dark bed: it takes the shop's palette instead of
                 sitting in a black band, and on a wide screen it shares the card with the copy
                 rather than floating alone in the middle of it. */
              <div className="relative flex items-center justify-center">
                <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_50%_45%,rgba(0,0,0,0.4),transparent_72%)]" aria-hidden="true" />
                <img
                  src="/cover-default.png"
                  alt={shop?.name_ar ?? ''}
                  width="560"
                  height="342"
                  className="relative h-28 w-auto sm:h-40"
                />
              </div>
            )}
            <div>
              <span className="mb-4 inline-flex items-center gap-2 rounded-full bg-white/15 px-3 py-1 text-xs font-bold text-accent-74 backdrop-blur-sm"><Leaf className="h-3.5 w-3.5" /> {t('heroBadge')}</span>
              <h2 className="font-display text-3xl font-bold leading-tight sm:text-4xl">{t('heroTitle')}</h2>
              <p className="mt-3 max-w-md text-sm leading-7 text-on-hero/80">{t('heroBody')}</p>
              <button type="button" onClick={() => categories[0] && scrollToSection(categories[0].id)} className="mt-6 inline-flex items-center gap-2 rounded-full bg-accent px-5 py-3 text-sm font-extrabold text-on-accent shadow-sm active:scale-95">
                {t('browseMenu')} <ArrowDown className="h-4 w-4" />
              </button>
            </div>
          </div>
        </div>
      </section>

      <main className="flex-1 pb-24">
        {categories.length === 0 && loading
          ? <div className="mx-auto max-w-6xl px-4 py-24 text-center text-sm font-bold text-muted">{t('loadingMenu')}</div>
          : <ProductGrid categories={categories} registerSection={registerSection} />}

        <StoreInfo />
      </main>

      <Footer />

      <CartButton onOpen={() => setCartOpen(true)} />

      {searchOpen && <SearchOverlay categories={categories} onClose={() => setSearchOpen(false)} />}
      {cartOpen && <CartDrawer onClose={() => setCartOpen(false)} />}
    </div>
  )
}
