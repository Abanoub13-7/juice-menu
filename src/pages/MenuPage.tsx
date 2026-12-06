import { useEffect, useRef, useState } from 'react'
import Header from '../components/Header'
import CategoryNav from '../components/CategoryNav'
import ProductGrid from '../components/ProductGrid'
import Footer from '../components/Footer'
import SearchOverlay from '../components/SearchOverlay'
import CartButton from '../components/CartButton'
import CartDrawer from '../components/CartDrawer'
import PreviousOrdersPanel from '../components/PreviousOrdersPanel'
import StoreInfo from '../components/StoreInfo'
import { useActiveSection } from '../hooks/useActiveSection'
import { useLiveMenu } from '../hooks/useLiveMenu'
import { ArrowDown, Bike, Leaf } from 'lucide-react'
import { getStoredCustomerOrders, forgetCustomerOrder, type StoredCustomerOrder } from '../lib/customerOrderStorage'
import { getOrderByToken } from '../lib/orders'
import type { OrderStatus } from '../types/order'
import { useShopIfReady, useShopSubscription } from '../context/ShopContext'
import ShopUnavailable from '../components/ShopUnavailable'
import PhotoVeil from '../components/PhotoVeil'
import { useLanguage } from '../lib/language'
import { getPublicDelivery, type PublicDelivery } from '../lib/delivery'
import { nextDeliveryOpening } from '../lib/deliveryHours'
import { useLocation } from 'react-router-dom'
import {
  forgetTableSession,
  openTableSessionByToken,
  tableTokenFromSearch,
  rememberTableSession,
  storedTableSession,
  tableFromSearch,
  isTableVisit,
  markTableVisit,
  tableSessionStatus,
  type TableSession,
  TableError,
} from '../lib/tables'

export default function MenuPage() {
  const subscription = useShopSubscription()
  const shop = useShopIfReady()
  // The shop's own cover when it has one. Without it the built-in photo stays, so a shop
  // that sets nothing looks exactly as before.
  const cover = shop?.cover_url ?? null
  const [searchOpen, setSearchOpen] = useState(false)
  const [cartOpen, setCartOpen] = useState(false)
  const [ordersOpen, setOrdersOpen] = useState(false)
  const ordersTriggerRef = useRef<HTMLButtonElement | null>(null)
  const [savedOrders, setSavedOrders] = useState<StoredCustomerOrder[]>([])
  const [orderStatuses, setOrderStatuses] = useState<Record<string, OrderStatus | 'loading' | 'unavailable'>>({})
  const { categories, loading, error } = useLiveMenu()
  const { t, pick } = useLanguage()
  // The visit the guest opened by scanning a table card. Without one the menu is
  // only a menu: the cart still builds, but the order has no table to go to.
  const location = useLocation()
  const [tableSession, setTableSession] = useState<TableSession | null>(() => storedTableSession())
  // A menu reached from a table's code is that table's menu, even while the table
  // is closed: it offers no delivery, because delivery is the plain link's job.
  const tableMenu = Boolean(tableTokenFromSearch(location.search)) || isTableVisit()
  const [tableClosed, setTableClosed] = useState(false)
  const [tableRefused, setTableRefused] = useState(false)
  /** An old card carried the table number. The number stopped being a key. */
  const [legacyCode, setLegacyCode] = useState(false)
  // The shop's delivery settings, read once per shop. A shop that does not deliver,
  // or a database without the delivery columns yet, simply gets null here.
  const [delivery, setDelivery] = useState<PublicDelivery | null>(null)
  // A shut delivery line says when it opens instead of leaving a dead "closed" on the first screen.
  const deliveryOpening = delivery && delivery.today?.open_now === false ? nextDeliveryOpening(delivery.hours) : null
  useEffect(() => {
    let cancelled = false
    if (!shop?.id) return
    void getPublicDelivery(shop.id).then((value) => { if (!cancelled) setDelivery(value?.enabled ? value : null) })
    return () => { cancelled = true }
  }, [shop?.id])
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

  useEffect(() => {
    let cancelled = false
    const scanned = tableFromSearch(location.search)
    const token = tableTokenFromSearch(location.search)

    async function resolveTable() {
      if (!token && scanned) {
        // The old cards pointed at ?table=<number>. A number is not a key any more,
        // so this says what to do instead of failing like a broken link.
        setLegacyCode(true)
        return
      }
      if (token) {
        // This tab arrived from a table's own card, so the visit is that table's
        // from here on, including after a trip to the order page and back.
        markTableVisit()
        try {
          const session = await openTableSessionByToken(token)
          if (cancelled) return
          rememberTableSession(session)
          setTableSession(session)
          setTableClosed(false)
          setTableRefused(false)
        } catch (err) {
          if (cancelled) return
          // Staff closed this table, and a scan cannot open it: say so rather than
          // leaving the guest with a menu that silently refuses the order.
          setTableSession(null)
          setTableClosed(false)
          setTableRefused(err instanceof TableError && err.code === 'table-closed')
        }
        return
      }
      // No table in the link. A plain shop link is delivery and browsing only, so
      // it carries nothing about tables: the only visit it continues is one this
      // tab opened from a table's code a moment ago, not a session left behind by
      // an earlier scan. Anything else stays out of the cart and out of the header.
      const stored = storedTableSession()
      if (!stored || !isTableVisit()) return
      const status = await tableSessionStatus(stored.session_id)
      if (cancelled) return
      if (status === 'open') setTableSession(stored)
      else {
        forgetTableSession()
        setTableSession(null)
        setTableClosed(status === 'closed')
      }
    }

    void resolveTable()
    return () => { cancelled = true }
  }, [location.search])

  // The cashier can close the table while the guest is still reading the menu, so
  // the page checks now and then and turns the submit button off rather than
  // letting the guest fill a cart it cannot send.
  useEffect(() => {
    if (!tableSession) return
    const timer = window.setInterval(async () => {
      const status = await tableSessionStatus(tableSession.session_id)
      if (status === 'closed') {
        forgetTableSession()
        setTableSession(null)
        setTableClosed(true)
      }
    }, 20000)
    return () => window.clearInterval(timer)
  }, [tableSession])

  const closeOrders = () => {
    setOrdersOpen(false)
    ordersTriggerRef.current?.focus()
  }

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
      {/* The table and the guest's own orders ride in the header's second line: they are
          chips there, not bars of their own, so the first product comes up a screen sooner. */}
      <Header
        onSearchOpen={() => setSearchOpen(true)}
        onStoreInfoOpen={scrollToStoreInfo}
        tableNumber={tableSession?.table_number ?? null}
        ordersCount={savedOrders.length}
        ordersOpen={ordersOpen}
        onOrdersOpen={() => setOrdersOpen(true)}
        ordersButtonRef={ordersTriggerRef}
      />

      {/* A closed table says its piece in one small line: it is a note about this table,
          not a banner, and it must not push the menu down or reach under the sticky bars. */}
      {(tableClosed || tableRefused || legacyCode) && !tableSession && (
        <div className="mx-auto w-full max-w-6xl px-4 pt-2 sm:px-6">
          <p
            role="status"
            className="inline-flex max-w-full items-center gap-1.5 rounded-full bg-amber-100 px-2.5 py-1 text-[11px] font-extrabold leading-4 text-amber-900"
          >
            <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-amber-600" aria-hidden="true" />
            <span className="min-w-0 truncate">{legacyCode ? 'الكود ده قديم، امسح الكود الجديد من الطاولة' : t('tableClosedShort')}</span>
          </p>
        </div>
      )}
      {categories.length > 0 && <CategoryNav categories={categories} activeId={activeId} onSelect={scrollToSection} />}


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
              {/* A menu opened from a table's code is dine-in for that table: delivery is
                  not offered there at all, and the cart is the table's own. */}
              {delivery && !tableMenu && (
                <button
                  type="button"
                  onClick={() => setCartOpen(true)}
                  className="ms-2 mt-6 inline-flex items-center gap-2 rounded-full border border-white/40 px-5 py-3 text-sm font-extrabold text-on-hero active:scale-95"
                >
                  <Bike className="h-4 w-4" aria-hidden="true" />
                  {pick('Delivery', delivery.name || 'توصيل')}
                  {delivery.today?.open_now === false && (
                    <span className="text-[11px] font-bold opacity-80">
                      {deliveryOpening
                        ? pick(
                            deliveryOpening.inDays > 0 ? `opens tomorrow ${deliveryOpening.label.en}` : `opens ${deliveryOpening.label.en}`,
                            deliveryOpening.inDays > 0 ? `يفتح بكرة ${deliveryOpening.label.ar}` : `يفتح ${deliveryOpening.label.ar}`,
                          )
                        : pick('(closed)', '(مقفول)')}
                    </span>
                  )}
                </button>
              )}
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
      {cartOpen && <CartDrawer onClose={() => setCartOpen(false)} tableSession={tableSession} delivery={tableMenu ? null : delivery} tableMenu={tableMenu} />}

      {ordersOpen && savedOrders.length > 0 && (
        <PreviousOrdersPanel orders={savedOrders} statuses={orderStatuses} onClose={closeOrders} />
      )}
    </div>
  )
}
