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
import TableClosed from '../components/TableClosed'
import PhotoVeil from '../components/PhotoVeil'
import { useLanguage } from '../lib/language'
import { getPublicDelivery, type PublicDelivery } from '../lib/delivery'
import { setStorageTableScope } from '../lib/scopedStorage'
import { useOnline } from '../hooks/useOnline'
import { useCart } from '../context/CartContext'
import { nextDeliveryOpening } from '../lib/deliveryHours'
import { useLocation } from 'react-router-dom'
import {
  forgetTableSession,
  currentPosition,
  openTableSessionByToken,
  tableTokenFromSearch,
  rememberTableSession,
  tableFromSearch,
  clearTableVisit,
  forgetTableToken,
  storedTableSessionForToken,
  rememberTableToken,
  markTableVisit,
  tableSessionStatus,
  type TableSession,
  TableError,
} from '../lib/tables'

/** Whether a failed call failed because there was no connection, rather than because the
 *  database said no. Supabase reports both as an error object, so the wording is all
 *  there is to go on, and a refused table keeps its own message. */
function isNetworkFailure(err: unknown): boolean {
  if (err instanceof TableError && err.code === 'table-closed') return false
  const cause = err instanceof Error ? (err as { cause?: unknown }).cause : null
  const message = err instanceof Error
    ? `${err.message} ${cause instanceof Error ? cause.message : ''}`
    : ''
  return /failed to fetch|network|fetch failed|load failed|timed? ?out|offline/i.test(message)
}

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
  const { categories, loading, error, savedAt } = useLiveMenu()
  const { t, pick, money } = useLanguage()
  const online = useOnline()
  const { reconciled, dismissReconciled } = useCart()
  // The visit the guest opened by scanning a table card. Without one the menu is
  // only a menu: the cart still builds, but the order has no table to go to.
  const location = useLocation()
  // Resolve only the current URL token. Never paint a remembered table before
  // that token is checked, including when this tab previously scanned a card.
  const [tableSession, setTableSession] = useState<TableSession | null>(null)
  // A menu reached from a table's code is that table's menu, even while the table
  // is closed: it offers no delivery, because delivery is the plain link's job.
  const tableMenu = Boolean(tableTokenFromSearch(location.search))
  const [tableClosed, setTableClosed] = useState(false)
  /** The number of the table a scan found closed, when the server told us which one. */
  const [closedTableNumber, setClosedTableNumber] = useState<number | null>(null)
  const [tableRefused, setTableRefused] = useState(false)
  // The visit ran out of its hour and the phone is not at the shop: the card alone cannot
  // open a new one, so the guest is told why and sent to the cashier.
  const [tableExpired, setTableExpired] = useState<string | null>(null)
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
    void getPublicDelivery(shop.id)
      .then((value) => { if (!cancelled) setDelivery(value?.enabled ? value : null) })
      // A shop's delivery settings are the first thing to go with no connection; the
      // menu itself still opens, it just stops offering delivery until they are read.
      .catch(() => { if (!cancelled) setDelivery(null) })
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
        setStorageTableScope(null)
        return
      }
      if (token) {
        // This tab arrived from a table's own card, so the visit is that table's
        // from here on, including after a trip to the order page and back.
        markTableVisit()
        rememberTableToken(token)
        // The card's own token files the cart and the saved menu under this table. It is
        // in the link, so it works with no connection at all: a guest who rescans the
        // same card is back on his own picks, and another table's card never shows them.
        setStorageTableScope(token)
        try {
          let session: TableSession
          try {
            session = await openTableSessionByToken(token)
          } catch (err) {
            // Only a renewal needs the position, and only after the hour: a first scan is
            // never asked for it. One retry with the phone's own fix, then the refusal
            // stands and the guest is sent to the cashier.
            if (!(err instanceof TableError && err.code === 'table-expired') || typeof navigator === 'undefined' || !navigator.geolocation) {
              throw err
            }
            const position = await currentPosition()
            session = await openTableSessionByToken(token, position)
          }
          if (cancelled) return
          rememberTableSession({ ...session, token })
          setTableSession(session)
          setTableClosed(false)
          setTableRefused(false)
          setTableExpired(null)
        } catch (err) {
          if (cancelled) return
          // A phone with no connection cannot ask whether the table is open. That is not
          // a closed table: the guest keeps the visit he already opened from this same
          // card, picks what he wants, and the page says nothing can be sent yet.
          if (!navigator.onLine || isNetworkFailure(err)) {
            setTableSession(storedTableSessionForToken(token))
            setTableClosed(false)
            setTableRefused(false)
            return
          }
          // Staff closed this table, and a scan cannot open it: say so rather than
          // leaving the guest with a menu that silently refuses the order.
          setTableSession(null)
          setTableClosed(false)
          const named = err instanceof TableError && err.code === 'table-closed'
            ? /Table is closed:(\d+)/.exec(err.message ?? '')
            : null
          setClosedTableNumber(named ? Number(named[1]) : null)
          setTableRefused(err instanceof TableError && err.code === 'table-closed')
          setTableExpired(err instanceof TableError && err.code === 'table-expired' ? err.userMessage : null)
        }
        return
      }
      // A plain shop link is a delivery menu and nothing else. It never continues a
      // visit: whatever this tab remembers from an earlier scan is dropped here, so
      // the link cannot show a table label or take an order on someone's table.
      forgetTableSession()
      forgetTableToken()
      clearTableVisit()
      setStorageTableScope(null)
      setTableSession(null)
      if (scanned) setLegacyCode(true)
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

  // The clock time of the read the saved menu came from, in the language on screen.
  const savedTime = savedAt
    ? new Date(savedAt).toLocaleTimeString(pick('en-GB', 'ar-EG'), { hour: '2-digit', minute: '2-digit' })
    : ''

  const closeOrders = () => {
    setOrdersOpen(false)
    ordersTriggerRef.current?.focus()
  }

  const scrollToStoreInfo = () => {
    document.getElementById('store-info')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  // A table staff closed is not a menu with a note on it: it is a closed table. The guest
  // gets one clear screen with the number in front of him and nothing to order, because a
  // scan cannot open a table by itself. The row, the code and the history all stay.
  if (tableMenu && !tableSession && (tableRefused || tableClosed || tableExpired)) {
    return (
      <TableClosed
        nameAr={shop?.name_ar ?? ''}
        nameEn={shop?.name_en ?? null}
        phone={shop?.phone ?? null}
        tableNumber={closedTableNumber ?? tableFromSearch(location.search)}
        expired={tableExpired}
      />
    )
  }

  // A shop the database says is not serving shows a message instead of the menu and the
  // order form: suspended, past due, or with no plan at all. `serving` is the single
  // answer, and the order itself is refused in the database too, so hiding the UI is not
  // what stops it. A database that has not been updated yet sends no `serving`, and then
  // only a suspension closes the shop, exactly as before.
  const notServing = subscription?.serving === false || subscription?.subscription_status === 'suspended'
  if (notServing) {
    return <ShopUnavailable />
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
      {!online && tableMenu && !tableSession && (
        <div className="bg-paper">
        <div className="mx-auto w-full max-w-6xl px-4 py-2 sm:px-6">
          <p role="status" className="inline-flex max-w-full items-center gap-1.5 rounded-full bg-amber-100 px-2.5 py-1 text-[11px] font-extrabold leading-4 text-amber-900">
            <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-amber-600" aria-hidden="true" />
            <span className="min-w-0 truncate">{pick('No connection: the table is not confirmed yet', 'مفيش نت: الطاولة مش متأكدة لسه')}</span>
          </p>
        </div>
        </div>
      )}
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
      {/* A menu that came from the phone, not from the shop. It says which visit it was
          saved on and what that means: the picks are kept, the order is not going anywhere
          until the connection is back. Nothing here is ever dressed up as the live menu. */}
      {savedAt && (
        <div className="bg-paper">
        <div className="mx-auto w-full max-w-6xl px-4 py-2 sm:px-6">
          <div role="status" className="rounded-2xl border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-amber-900">
            <p className="text-[12.5px] font-extrabold leading-5">
              {pick(
                `Saved menu from your last visit · ${savedTime}`,
                `منيو محفوظ من آخر زيارة · ${savedTime}`,
              )}
            </p>
            <p className="mt-0.5 text-[11.5px] font-semibold leading-5 text-amber-800">
              {pick(
                'No connection right now. Your picks stay on your phone, but the order cannot be sent until the connection is back.',
                'مفيش نت دلوقتي. اختياراتك محفوظة على تليفونك، بس الأوردر مش هينفع يتبعت غير لما الشبكة ترجع.',
              )}
            </p>
          </div>
        </div>
        </div>
      )}

      {/* The live menu came back and disagreed with the saved cart. Said once, plainly. */}
      {reconciled && online && (
        <div className="bg-paper">
        <div className="mx-auto w-full max-w-6xl px-4 py-2 sm:px-6">
          <div role="status" className="rounded-2xl border border-line bg-paper-92 px-3.5 py-2.5">
            <p className="text-[12.5px] font-extrabold leading-5 text-ink">
              {pick('The menu changed since your last visit', 'المنيو اتغيرت عن آخر زيارة')}
            </p>
            <ul className="mt-1 space-y-0.5 text-[11.5px] font-semibold leading-5 text-muted">
              {reconciled.removed.map((item) => (
                <li key={`r-${item.productName}-${item.sizeLabel}`}>
                  {pick(`Removed: ${item.productName} (${item.sizeLabel})`, `اتشال: ${item.productName} (${item.sizeLabel})`)}
                </li>
              ))}
              {reconciled.repriced.map((item) => (
                <li key={`p-${item.productName}-${item.sizeLabel}`}>
                  {pick(
                    `${item.productName} (${item.sizeLabel}): ${money(item.from)} → ${money(item.to)}`,
                    `${item.productName} (${item.sizeLabel}): ${money(item.from)} ← ${money(item.to)}`,
                  )}
                </li>
              ))}
            </ul>
            <button
              type="button"
              onClick={dismissReconciled}
              className="mt-1.5 text-[11.5px] font-extrabold text-brand-strong underline"
            >
              {pick('Got it', 'تمام')}
            </button>
          </div>
        </div>
        </div>
      )}

      {/* The bar arrives with the menu. Held to the height it takes at each width while
          the menu is still loading, so the card under it is not shoved down the page a
          moment after the guest starts reading it. */}
      {categories.length > 0 ? (
        <CategoryNav categories={categories} activeId={activeId} onSelect={scrollToSection} />
      ) : (
        <div aria-hidden="true" className="sticky z-20 min-h-[59px] border-b border-line bg-paper/95 md:min-h-[101px]" />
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

      <main className="flex-1 pb-32">
        {categories.length === 0 && loading
          ? <div className="mx-auto flex min-h-[60vh] max-w-6xl items-start justify-center px-4 pt-24 text-center text-sm font-bold text-muted">{t('loadingMenu')}</div>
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
