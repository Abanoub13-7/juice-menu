import { useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { useLocation, useNavigate, useParams } from 'react-router-dom'
import { Download } from 'lucide-react'
import { getOrderByToken, subscribeToOrder, OrderError } from '../lib/orders'
import type { OrderWithItems } from '../types/order'
import { useLanguage } from '../lib/language'
import { getCatalog, getMenuSizeLabels } from '../lib/catalog'
import { getMenuAddons } from '../lib/addons'
import type { StringKey } from '../i18n/strings'
import StatusBadge from '../components/StatusBadge'
import { useStoreConfig } from '../context/ShopContext'
import { isSupabaseConfigured } from '../lib/supabase'
import { orderStatusLabel, ORDER_STATUS_SEQUENCE } from '../types/order'
import { forgetCustomerOrder, getActiveCustomerOrderToken, setActiveCustomerOrderToken } from '../lib/customerOrderStorage'
import { useShopPath } from '../context/ShopContext'
import { storedTableToken } from '../lib/tables'
import { getDeliveryTracking, mapLink, type DeliveryTracking } from '../lib/delivery'
import { MapPin } from 'lucide-react'

export default function OrderPage() {
  const p = useShopPath()
  const { t, lang, money, pick } = useLanguage()
  const storeConfig = useStoreConfig()
  const location = useLocation()
  const navigate = useNavigate()
  const { token: urlToken } = useParams()
  const locationToken = (location.state as { token?: string } | null)?.token
  const token = urlToken ?? locationToken ?? getActiveCustomerOrderToken()
  const [order, setOrder] = useState<OrderWithItems | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<{ key?: StringKey; text?: string } | null>(null)
  const [englishNames, setEnglishNames] = useState<{ products: Record<string, string>; addons: Record<string, string>; sizes: Record<string, string> }>({ products: {}, addons: {}, sizes: {} })
  const [retryKey, setRetryKey] = useState(0)
  // A delivery order waits for the shop to call and confirm it. This reads that
  // state (and the address and pin) on its own, so a table order is untouched.
  const [tracking, setTracking] = useState<DeliveryTracking | null>(null)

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
          unsubscribe = subscribeToOrder(orderToken, setOrder)
        }
      } catch (err) {
        setError(err instanceof OrderError ? { text: err.userMessage } : { key: 'orderLoadFailed' })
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
      void getDeliveryTracking(token).then((value) => { if (!cancelled) setTracking(value) })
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

  if (loading) return <CenteredMessage>{t('loadingOrder')}</CenteredMessage>
  if (error || !order) {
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

  return (
    <div className="min-h-screen flex flex-col items-center bg-paper px-4 py-8 text-ink print:py-2">
      <div className="w-full max-w-md">
        <div className="text-center mb-6 print:mb-3">
          <p className="font-display text-2xl font-bold text-brand-strong">{pick(order.shop?.name_en ?? storeConfig.nameEn, order.shop?.name_ar ?? storeConfig.nameAr)}</p>
          <p className="text-[11px] text-muted-55 print:text-black">{lang === 'en' ? (order.shop?.name_ar ?? storeConfig.nameAr) : (order.shop?.name_en ?? storeConfig.nameEn)}</p>
        </div>

        {tracking && !tracking.delivery_confirmed && (
          <div role="status" className="mb-3 rounded-[20px] border border-amber-300 bg-amber-50 px-4 py-3 text-center print:hidden">
            <p className="text-[13.5px] font-extrabold text-amber-900">{lang === 'en' ? 'Waiting for the shop to confirm' : 'الطلب مستني تأكيد المحل'}</p>
            <p className="mt-1 text-[11.5px] font-bold leading-5 text-amber-800">
              {lang === 'en'
                ? 'They will call you to confirm before preparing it.'
                : 'هنكلمك على الرقم اللي كتبته نتأكد من الطلب، وبعدها نبدأ نحضّره.'}
            </p>
          </div>
        )}

        <div className="rounded-[24px] bg-white border border-line p-5 mb-4 shadow-sm print:border-black print:bg-white print:text-black">
          <div className="flex items-center justify-between mb-3">
            <div>
              <p className="text-[11px] text-muted-55 print:text-black">{t('orderNumber')}</p>
              <p dir="ltr" className="font-mono font-bold text-lg text-ink print:text-black">
                {order.display_code}
              </p>
            </div>
            <div className="print:hidden">
              <StatusBadge status={order.status} large lang={lang} />
            </div>
          </div>

          <div className="mb-4 grid grid-cols-4 gap-1 print:hidden" aria-label={t('orderStages')}>
            {ORDER_STATUS_SEQUENCE.map((status, index) => {
              const currentIndex = ORDER_STATUS_SEQUENCE.indexOf(order.status)
              const complete = index <= currentIndex
              return (
                <div key={status} className="relative text-center">
                  {index > 0 && <span className={`absolute left-1/2 right-1/2 top-2 h-0.5 -translate-x-1/2 ${complete ? 'bg-brand' : 'bg-line'}`} aria-hidden="true" />}
                  <span className={`relative z-10 mx-auto block h-4 w-4 rounded-full border-2 ${complete ? 'border-brand bg-brand' : 'border-line-81 bg-white'}`} aria-hidden="true" />
                  <span className={`mt-1 block text-[10px] leading-tight ${complete ? 'font-bold text-brand-strong' : 'text-muted-55'}`}>{orderStatusLabel(status, lang)}</span>
                </div>
              )
            })}
          </div>

          <div className="flex flex-col gap-2 border-t border-line pt-3 print:border-black">
            {order.items.map((item) => (
              <div key={item.id} className="flex items-start justify-between gap-3 text-sm">
                <div className="min-w-0 flex-1 break-words text-ink print:text-black">
                  {englishNames.products[item.product_id] ?? item.product_name_snapshot} <span dir={lang === 'en' ? 'ltr' : undefined} className="text-muted-55 print:text-black">({lang === 'en' ? (englishNames.sizes[item.size] ?? item.size) : item.size})</span>
                  {item.addons?.length > 0 && <p className="mt-1 text-xs leading-5 text-brand-strong print:text-black"><span className="font-bold">{t('extrasLabel')}</span>{item.addons.map((addon) => (englishNames.addons[addon.id] ?? addon.name) + ' (+' + money(Number(addon.price)) + ')').join(lang === 'en' ? ', ' : '، ')}</p>}
                  {item.notes && <p className="mt-1 text-xs leading-5 text-muted print:text-black"><span className="font-bold">{t('notesLabel')}</span>{item.notes}</p>}
                </div>
                <span className="shrink-0 text-end text-muted print:text-black">
                  {item.quantity} × {Number(item.unit_price) + Number(item.addons_total ?? 0)} = {money(Number(item.subtotal))}
                </span>
              </div>
            ))}
          </div>

          {tracking && (
            <div className="mt-3 flex flex-col gap-1 border-t border-line pt-3 text-[12.5px] print:border-black">
              <p className="text-muted print:text-black"><span className="font-bold">{lang === 'en' ? 'Address: ' : 'العنوان: '}</span>{tracking.customer_address}</p>
              <p className="text-muted print:text-black"><span className="font-bold">{lang === 'en' ? 'Area: ' : 'المنطقة: '}</span>{tracking.delivery_area}{tracking.delivery_fee ? ' — ' + money(Number(tracking.delivery_fee)) : ''}</p>
              <p className="text-muted print:text-black"><span className="font-bold">{lang === 'en' ? 'Phone: ' : 'الموبايل: '}</span><span dir="ltr">{tracking.customer_phone}</span></p>
              <p className="text-muted print:text-black"><span className="font-bold">{lang === 'en' ? 'Payment: ' : 'الدفع: '}</span>{tracking.payment_method === 'vodafone_cash' ? (lang === 'en' ? 'Vodafone Cash' : 'فودافون كاش') : (lang === 'en' ? 'Cash on delivery' : 'كاش عند الاستلام')}</p>
              {tracking.customer_location && (
                <a href={mapLink(tracking.customer_location)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-[12px] font-bold text-brand-strong">
                  <MapPin className="h-3.5 w-3.5" aria-hidden="true" /> {lang === 'en' ? 'Your pin' : 'اللوكيشن اللي بعتّه'}
                </a>
              )}
            </div>
          )}

          <div className="flex items-center justify-between border-t border-line mt-3 pt-3 print:border-black">
            <span className="font-bold text-ink print:text-black">{t('total')}</span>
            <span className="font-display text-xl text-brand-strong print:text-black">{money(Number(order.total_amount))}</span>
          </div>

          <p className="mt-2 text-[11px] text-muted-55 print:text-black">
            {new Date(order.created_at).toLocaleString(lang === 'en' ? 'en-GB' : 'ar-EG')}
          </p>
        </div>

        <div className="print:hidden">
          <div className="flex gap-2 mt-4">
            <button
              type="button"
              onClick={() => window.print()}
              className="w-full flex items-center justify-center gap-1.5 rounded-full bg-white border border-line py-2.5 text-sm font-bold text-ink active:scale-95"
            >
              <Download className="h-4 w-4" />
              {t('printSave')}
            </button>
          </div>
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
            className="mt-2 w-full rounded-full py-2 text-center text-[13px] font-bold text-brand-strong active:scale-95"
          >
            {lang === 'en' ? 'Back to the menu' : 'رجوع للمنيو'}
          </button>
        </div>
      </div>
    </div>
  )
}

function CenteredMessage({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-screen flex items-center justify-center px-6 text-center text-cream/70 text-sm">
      {children}
    </div>
  )
}
