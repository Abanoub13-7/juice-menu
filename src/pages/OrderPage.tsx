import { useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { useLocation, useNavigate, useParams } from 'react-router-dom'
import { Check, MapPin, Phone, WifiOff } from 'lucide-react'
import { getOrderByToken, subscribeToOrder, OrderError } from '../lib/orders'
import type { OrderSummary } from '../components/CartDrawer'
import type { OrderWithItems } from '../types/order'
import type { OrderStatus } from '../types/order'
import { useLanguage } from '../lib/language'
import { getCatalog, getMenuSizeLabels } from '../lib/catalog'
import { getMenuAddons } from '../lib/addons'
import type { StringKey } from '../i18n/strings'
import StatusBadge from '../components/StatusBadge'
import { useStoreConfig } from '../context/ShopContext'
import { isSupabaseConfigured } from '../lib/supabase'
import { orderStatusLabel, orderStatusSequence } from '../types/order'
import { forgetCustomerOrder, getActiveCustomerOrderToken, setActiveCustomerOrderToken } from '../lib/customerOrderStorage'
import { useShopPath } from '../context/ShopContext'
import { storedTableToken } from '../lib/tables'
import { getDeliveryTracking, mapLink, type DeliveryTracking } from '../lib/delivery'
import { useOnlineStatus, useTick } from '../hooks/useOnlineStatus'

export default function OrderPage() {
  const p = useShopPath()
  const { t, lang, money, pick } = useLanguage()
  const storeConfig = useStoreConfig()
  const location = useLocation()
  const navigate = useNavigate()
  const { token: urlToken } = useParams()
  const routeState = location.state as { token?: string; summary?: OrderSummary } | null
  const locationToken = routeState?.token
  // What the order was written with, handed over by the screen that placed it: the page
  // can show the code, the total and the first step before the row is read back.
  const summary = routeState?.summary ?? null
  const token = urlToken ?? locationToken ?? getActiveCustomerOrderToken()
  const [order, setOrder] = useState<OrderWithItems | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<{ key?: StringKey; text?: string } | null>(null)
  const [englishNames, setEnglishNames] = useState<{ products: Record<string, string>; addons: Record<string, string>; sizes: Record<string, string> }>({ products: {}, addons: {}, sizes: {} })
  const [retryKey, setRetryKey] = useState(0)
  // A delivery order waits for the shop to call and confirm it. This reads that
  // state (and the address and pin) on its own, so a table order is untouched.
  const [tracking, setTracking] = useState<DeliveryTracking | null>(null)
  // When the page last read the order successfully. A page left open on a dropped
  // connection keeps its last status, and has to say so rather than look live.
  const [lastUpdatedAt, setLastUpdatedAt] = useState<number | null>(null)
  const online = useOnlineStatus()
  const clock = useTick()

  useEffect(() => {
    if (!token) {
      setLoading(false)
      setError({ key: 'orderLinkInvalid' })
      return
    }
    const orderToken = token
    setActiveCustomerOrderToken(orderToken)
    let unsubscribe: (() => void) | undefined

    async function load() {
      try {
        setLoading(true)
        setError(null)
        const found = await getOrderByToken(orderToken)
        if (!found) {
          forgetCustomerOrder(orderToken)
          setError({ key: 'orderNotFound' })
        } else {
          setOrder(found)
          setLastUpdatedAt(Date.now())
          unsubscribe = subscribeToOrder(orderToken, (fresh) => {
            setOrder(fresh)
            setLastUpdatedAt(Date.now())
          })
        }
      } catch (err) {
        // A failed read on a phone with no connection is not a broken link, and saying
        // the link is invalid would send the customer to the shop for nothing.
        if (typeof navigator !== 'undefined' && !navigator.onLine) setError({ key: 'offlineTryAgain' })
        else setError(err instanceof OrderError ? { text: err.userMessage } : { key: 'orderLoadFailed' })
      } finally {
        setLoading(false)
      }
    }

    load()
    return () => unsubscribe?.()
  }, [retryKey, token])

  useEffect(() => {
    if (!token) return
    let cancelled = false
    const load = () => {
      // A read that fails leaves the address block as it was. Dropping it told the
      // customer their own address had gone, when only the connection had.
      void getDeliveryTracking(token).then((value) => {
        if (cancelled || !value) return
        setTracking(value)
        setLastUpdatedAt(Date.now())
      })
    }
    load()
    const timer = window.setInterval(load, 8000)
    return () => { cancelled = true; window.clearInterval(timer) }
  }, [token])

  // The order keeps the names it was placed with (Arabic). In English mode the current menu
  // supplies the English for the same product ids; anything it cannot match stays as placed.
  useEffect(() => {
    if (lang !== 'en' || !order) return
    let cancelled = false
    void Promise.all([getCatalog().catch(() => []), getMenuAddons().catch(() => []), getMenuSizeLabels().catch(() => ({}))]).then(([rows, addons, sizeLabels]) => {
      if (cancelled) return
      const products: Record<string, string> = {}
      for (const row of rows) if (row.product_name_en) products[row.product_id] = row.product_name_en
      const addonNames: Record<string, string> = {}
      for (const addon of addons) if (addon.nameEn) addonNames[addon.id] = addon.nameEn
      setEnglishNames({ products, addons: addonNames, sizes: sizeLabels })
    })
    return () => { cancelled = true }
  }, [lang, order?.id])


  if (!isSupabaseConfigured) {
    return (
      <CenteredMessage>
        {t('ordersOffline')}
      </CenteredMessage>
    )
  }

  // The order the page draws: the row it read, or - until that read lands - what the
  // write itself answered. Nothing here is guessed: the code, the total and the time are
  // the server's own, and the item list arrives with the read.
  const shown: OrderWithItems | null = order ?? (summary
    ? {
        id: '',
        public_token: token ?? '',
        display_code: summary.display_code,
        status: 'new' as OrderStatus,
        total_amount: summary.total_amount,
        created_at: summary.created_at,
        updated_at: summary.created_at,
        channel: summary.channel,
        delivery_confirmed: summary.channel === 'delivery' ? false : undefined,
        items: [],
      }
    : null)

  if (!shown && loading) return <CenteredMessage>{t('loadingOrder')}</CenteredMessage>
  if (error || !shown) {
    return (
      <CenteredMessage>
        <p>{error ? (error.key ? t(error.key) : error.text) : t('orderMissing')}</p>
        <button type="button" onClick={() => navigate(p())} className="mt-3 rounded-full border border-line px-4 py-2 text-sm font-bold">{t('backToMenu')}</button>
        {error && (
          <button
            type="button"
            onClick={() => setRetryKey((key) => key + 1)}
            className="mt-3 rounded-full bg-gold-400 px-4 py-2 text-sm font-bold text-teal-950"
          >
            {t('tryAgain')}
          </button>
        )}
      </CenteredMessage>
    )
  }

  // A delivery order has one step more than a table order, and its last step is
  // «تم التسليم», which only lights up when the driver confirms the handover.
  const channel = shown.channel ?? (tracking ? 'delivery' : null)
  const sequence = orderStatusSequence(channel)
  const cancelled = shown.status === 'cancelled'
  const currentIndex = sequence.indexOf(shown.status)
  const finished = !cancelled && currentIndex === sequence.length - 1
  const running = !cancelled && !finished
  // The shop confirms an online order by calling the customer. Until it does, the
  // first step is not a confirmation yet, so it must not be labelled as one.
  // A table order is the kitchen's the moment the guest sends it. An order from outside
  // the shop - delivery or pickup - is not: it sits in the cashier's queue until someone
  // there confirms it. Reading only «delivery» here told a pickup customer their order was
  // confirmed while it was still waiting.
  const awaitingConfirm = shown.status === 'new' && (channel === 'delivery' || channel === 'pickup')

  const stepLabel = (status: OrderStatus) => {
    if (status === 'new') return awaitingConfirm ? t('trackAwaitingConfirm') : t('trackConfirmed')
    return orderStatusLabel(status, lang)
  }
  const headline = cancelled ? orderStatusLabel('cancelled', lang) : stepLabel(shown.status)
  const hint = cancelled
    ? t('trackHintCancelled')
    : shown.status === 'new'
      ? (awaitingConfirm ? t('trackHintAwaiting') : t('trackHintConfirmed'))
      : shown.status === 'preparing'
        ? t('trackHintPreparing')
        : shown.status === 'ready'
          ? (channel === 'delivery' ? t('trackHintReadyDelivery') : channel === 'pickup' ? t('trackHintReadyPickup') : t('trackHintReadyTable'))
          : shown.status === 'on_the_way'
            ? t('trackHintOnTheWay')
            : shown.status === 'delivered'
              ? t('trackHintDelivered')
              : t('trackHintCompleted')
  const progress = sequence.length > 1 ? Math.max(currentIndex, 0) / (sequence.length - 1) : 1
  const shopPhone = shown.shop?.phone ?? storeConfig.phone ?? ''

  return (
    <div className="min-h-screen flex flex-col items-center bg-paper px-4 py-8 text-ink">
      <div className="w-full max-w-md">
        <div className="text-center mb-6">
          <p className="font-display text-2xl font-bold text-brand-strong">{pick(shown.shop?.name_en ?? storeConfig.nameEn, shown.shop?.name_ar ?? storeConfig.nameAr)}</p>
          <p className="text-[11px] text-muted-55">{lang === 'en' ? (shown.shop?.name_ar ?? storeConfig.nameAr) : (shown.shop?.name_en ?? storeConfig.nameEn)}</p>
        </div>

        {(!online || (lastUpdatedAt !== null && clock - lastUpdatedAt > 60000)) && (
          <div role="status" className="mb-3 flex items-start gap-2 rounded-[16px] border border-amber-300 bg-amber-50 px-3 py-2.5 text-[12px] font-bold leading-5 text-amber-900">
            <WifiOff className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <p>
              {online
                ? (lang === 'en' ? 'We cannot refresh right now' : 'مش قادرين نحدّث دلوقتي')
                : (lang === 'en' ? 'No connection right now' : 'مفيش نت دلوقتي')}
              {lastUpdatedAt
                ? (lang === 'en'
                    ? ` — last updated ${new Date(lastUpdatedAt).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}.`
                    : ` — آخر تحديث ${new Date(lastUpdatedAt).toLocaleTimeString('ar-EG-u-nu-latn', { hour: '2-digit', minute: '2-digit' })}.`)
                : '.'}
              {' '}
              {lang === 'en' ? 'The status below may be out of date.' : 'الحالة اللي تحت ممكن تكون قديمة.'}
            </p>
          </div>
        )}

        <div className="rounded-[24px] bg-white border border-line p-5 mb-4 shadow-sm">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-[11px] text-muted-55">{t('orderNumber')}</p>
              <p dir="ltr" className="font-mono font-bold text-lg text-ink">
                {shown.display_code}
              </p>
            </div>
            <StatusBadge status={shown.status} label={headline} large lang={lang} tone={awaitingConfirm ? 'pending' : undefined} />
          </div>

          <div
            className={
              'mt-4 rounded-[18px] border px-3.5 py-3 ' +
              (cancelled
                ? 'border-[#c5683e]/25 bg-[#c5683e]/8'
                : awaitingConfirm
                  ? 'border-amber-300 bg-amber-50'
                  : 'border-brand-89 bg-brand-96')
            }
          >
            <div className="flex items-start gap-2">
              <p
                className={
                  'flex-1 text-[12.5px] font-extrabold leading-6 ' +
                  (cancelled ? 'text-[#a24d2b]' : awaitingConfirm ? 'text-amber-900' : 'text-brand-strong')
                }
              >
                {hint}
              </p>
              {/* The waiting mark sits beside the sentence, not inside it, so a long
                  line can wrap without leaving three dots alone on their own row. */}
              {running && (
                <span className="order-typing mt-2.5 shrink-0" aria-hidden="true"><i /><i /><i /></span>
              )}
            </div>

            {!cancelled && (
              <div className="mt-3.5" aria-label={t('orderStages')} role="group">
                <div className="relative">
                  <div className="absolute inset-x-[10%] top-[9px] h-[2px] -translate-y-1/2 overflow-hidden rounded-full bg-line">
                    <span
                      className="absolute inset-y-0 start-0 rounded-full bg-brand transition-[width] duration-700 ease-out"
                      style={{ width: `${progress * 100}%` }}
                    />
                    {running && (
                      <span
                        className="order-step-sweep absolute inset-y-0 w-10 bg-gradient-to-r from-transparent via-brand/70 to-transparent"
                        style={{ insetInlineStart: `${progress * 100}%` }}
                        aria-hidden="true"
                      />
                    )}
                  </div>
                  <ol className="relative flex items-start">
                    {sequence.map((status, index) => {
                      const done = index < currentIndex
                      const current = index === currentIndex
                      return (
                        <li key={status} className="flex flex-1 flex-col items-center">
                          <span
                            className={
                              'order-step-dot relative z-10 flex h-[18px] w-[18px] items-center justify-center rounded-full border-2 ' +
                              (done
                                ? 'border-brand bg-brand'
                                : current
                                  ? 'border-brand bg-white' + (running ? ' order-step-dot--current' : '')
                                  : 'border-line-81 bg-white')
                            }
                            aria-hidden="true"
                          >
                            {done && <Check className="h-2.5 w-2.5 text-white" strokeWidth={4} />}
                            {current && <span className="h-2 w-2 rounded-full bg-brand" />}
                          </span>
                          <span
                            className={
                              'mt-1.5 block text-center text-[9.5px] leading-[1.3] ' +
                              (done || current ? 'font-extrabold text-brand-strong' : 'text-muted-55')
                            }
                          >
                            {stepLabel(status)}
                          </span>
                        </li>
                      )
                    })}
                  </ol>
                </div>
              </div>
            )}
          </div>

          <div className="mt-3 flex flex-col gap-2 border-t border-line pt-3">
            {shown.items.map((item) => (
              <div key={item.id} className="flex items-start justify-between gap-3 text-sm">
                <div className="min-w-0 flex-1 break-words text-ink">
                  {englishNames.products[item.product_id] ?? item.product_name_snapshot} <span dir={lang === 'en' ? 'ltr' : undefined} className="text-muted-55">({lang === 'en' ? (englishNames.sizes[item.size] ?? item.size) : item.size})</span>
                  {item.addons?.length > 0 && <p className="mt-1 text-xs leading-5 text-brand-strong"><span className="font-bold">{t('extrasLabel')}</span>{item.addons.map((addon) => (englishNames.addons[addon.id] ?? addon.name) + ' (+' + money(Number(addon.price)) + ')').join(lang === 'en' ? ', ' : '، ')}</p>}
                  {item.notes && <p className="mt-1 text-xs leading-5 text-muted"><span className="font-bold">{t('notesLabel')}</span>{item.notes}</p>}
                </div>
                <span className="shrink-0 text-end text-muted">
                  {item.quantity} × {Number(item.unit_price) + Number(item.addons_total ?? 0)} = {money(Number(item.subtotal))}
                </span>
              </div>
            ))}
            {!order && (
              <p className="text-[12px] font-bold text-muted-55">{t('orderDetailsArriving')}</p>
            )}
          </div>

          {tracking && (
            <div className="mt-3 flex flex-col gap-1 border-t border-line pt-3 text-[12.5px]">
              <p className="text-muted"><span className="font-bold">{lang === 'en' ? 'Address: ' : 'العنوان: '}</span>{tracking.customer_address}</p>
              <p className="text-muted"><span className="font-bold">{lang === 'en' ? 'Area: ' : 'المنطقة: '}</span>{tracking.delivery_area}{tracking.delivery_fee ? ' — ' + money(Number(tracking.delivery_fee)) : ''}</p>
              <p className="text-muted"><span className="font-bold">{lang === 'en' ? 'Phone: ' : 'الموبايل: '}</span><span dir="ltr">{tracking.customer_phone}</span></p>
              {/* An online order is paid in cash. An older order that was paid another way
                  says nothing here rather than claiming it was cash. */}
              {tracking.payment_method !== 'vodafone_cash' && (
                <p className="text-muted"><span className="font-bold">{lang === 'en' ? 'Payment: ' : 'الدفع: '}</span>{lang === 'en' ? 'Cash on delivery' : 'كاش عند الاستلام'}</p>
              )}
              {tracking.customer_location && (
                <a href={mapLink(tracking.customer_location)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-[12px] font-bold text-brand-strong">
                  <MapPin className="h-3.5 w-3.5" aria-hidden="true" /> {lang === 'en' ? 'Your pin' : 'اللوكيشن اللي بعتّه'}
                </a>
              )}
            </div>
          )}

          <div className="flex items-center justify-between border-t border-line mt-3 pt-3">
            <span className="font-bold text-ink">{t('total')}</span>
            <span className="font-display text-xl text-brand-strong">{money(Number(shown.total_amount))}</span>
          </div>

          <p className="mt-2 text-[11px] text-muted-55">
            {new Date(shown.created_at).toLocaleString(lang === 'en' ? 'en-GB' : 'ar-EG-u-nu-latn')}
          </p>
        </div>

        {/* A table order is placed inside the shop, so calling the shop about it makes
            no sense. The row is for the customer waiting on a delivery. */}
        {shopPhone && (channel === 'delivery' || cancelled) && (
          <a
            href={`tel:${shopPhone.replace(/[^\d+]/g, '')}`}
            className="flex items-center justify-between gap-3 rounded-[20px] border border-brand-89 bg-white px-4 py-3 shadow-sm active:scale-[0.99]"
          >
            <span className="flex items-center gap-2.5 text-brand-strong">
              <span className="flex h-9 w-9 items-center justify-center rounded-full bg-brand-96">
                <Phone className="h-4 w-4" aria-hidden="true" />
              </span>
              <span className="flex flex-col">
                <span className="text-[13.5px] font-extrabold leading-tight">{t('callShop')}</span>
                <span className="text-[11px] font-bold leading-tight text-muted-55">{t('callShopHint')}</span>
              </span>
            </span>
            <span dir="ltr" className="font-mono text-[13px] font-bold text-ink">{shopPhone}</span>
          </a>
        )}

        {/* The guest lands here after ordering and the only other exit is the
            browser's back button. */}
        <button
          type="button"
          onClick={() => {
            // A guest who came from a table's card goes back to that table, so the
            // card's own token goes back in the link.
            // p() is the shop's own menu URL; p('menu') is a path that redirects to
            // it and drops the query, which would lose the table on the way back.
            const tableToken = storedTableToken()
            navigate(tableToken ? `${p()}?t=${tableToken}` : p())
          }}
          className="mt-3 w-full rounded-full py-2.5 text-center text-[13px] font-bold text-brand-strong active:scale-95"
        >
          {lang === 'en' ? 'Back to the menu' : 'رجوع للمنيو'}
        </button>
      </div>
    </div>
  )
}

function CenteredMessage({ children }: { children: ReactNode }) {
  return (
    // A column: the message and the buttons that belong to it are stacked, not laid out
    // side by side. In a row they sat on top of each other at phone width and the message
    // could not be read.
    <div className="min-h-screen flex flex-col items-center justify-center gap-1 px-6 text-center text-cream/70 text-sm">
      {children}
    </div>
  )
}
