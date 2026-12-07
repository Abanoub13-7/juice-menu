import { useCallback, useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'
import { AlertTriangle, Bike, CheckCircle2, MapPin, Phone, RefreshCw, Wallet } from 'lucide-react'
import { CONSOLE_PAGE, ConsoleGlow, ConsoleStyle, PANEL, money } from '../components/console'
import { driverDelivered, driverStart, driverView, type DriverOrder } from '../lib/driverLink'

/**
 * The page the driver opens from the link the shop sent. No login: the token in
 * the address is the whole credential, and it resolves to one order and nothing
 * else. It is not indexed, it sends no referrer, and it holds no analytics.
 *
 * Opening it does not move the order. «بدأت التوصيل» moves ready -> on_the_way
 * and «تم التسليم» moves on_the_way -> delivered, each once, both recorded in the
 * database with the link that did it.
 */
const PAYMENT: Record<string, string> = {
  cash: 'كاش — حصّل المبلغ من العميل',
  vodafone_cash: 'فودافون كاش — متحصّلش المبلغ تاني',
}

export default function DriverPage() {
  const { token = '' } = useParams()
  const [order, setOrder] = useState<DriverOrder | null>(null)
  const [refusal, setRefusal] = useState<'invalid' | 'throttled' | 'offline' | null>(null)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<string | null>(null)
  const [deliveredAt, setDeliveredAt] = useState<string | null>(null)

  // Nothing about this page should be findable or traceable back to the link.
  useEffect(() => {
    const robots = document.createElement('meta')
    robots.name = 'robots'
    robots.content = 'noindex, nofollow, noarchive'
    const referrer = document.createElement('meta')
    referrer.name = 'referrer'
    referrer.content = 'no-referrer'
    document.head.appendChild(robots)
    document.head.appendChild(referrer)
    return () => {
      robots.remove()
      referrer.remove()
    }
  }, [])

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const result = await driverView(token)
      if (result.ok) {
        setOrder(result.order)
        setRefusal(null)
      } else {
        setOrder(null)
        setRefusal(result.reason === 'throttled' ? 'throttled' : 'invalid')
      }
    } catch {
      // A read that could not be made is not a dead link: the driver on a weak signal
      // must not be told to call the shop for a new one.
      setOrder(null)
      setRefusal(typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'invalid')
    } finally {
      setLoading(false)
    }
  }, [token])

  useEffect(() => {
    void load()
  }, [load])

  async function start() {
    setBusy(true)
    setNote(null)
    try {
      const result = await driverStart(token)
      if (result.ok) setOrder((current) => (current ? { ...current, status: 'on_the_way' } : current))
      else if (result.reason === 'not_ready') setNote('الطلب لسه بيتحضر. استنى لما المحل يجهزه.')
      else setRefusal('invalid')
    } catch {
      setNote('مش عارفين نوصل، جرّب تاني.')
    } finally {
      setBusy(false)
    }
  }

  async function deliver() {
    setBusy(true)
    setNote(null)
    try {
      const result = await driverDelivered(token)
      if (result.ok) {
        setDeliveredAt(result.delivered_at ?? new Date().toISOString())
        setOrder((current) => (current ? { ...current, status: 'delivered' } : current))
      } else if (result.reason === 'not_on_the_way') setNote('الطلب لسه ما اتحركش. اضغط «بدأت التوصيل» الأول.')
      else setRefusal('invalid')
    } catch {
      setNote('مش عارفين نوصل، جرّب تاني.')
    } finally {
      setBusy(false)
    }
  }

  if (loading) {
    return (
      <div dir="rtl" className={CONSOLE_PAGE}>
        <ConsoleStyle />
        <ConsoleGlow />
        <div className="relative mx-auto flex min-h-[70vh] max-w-md items-center justify-center">
          <RefreshCw className="h-6 w-6 animate-spin text-[#8ee035]" aria-hidden="true" />
        </div>
      </div>
    )
  }

  if (!order || refusal) {
    return (
      <div dir="rtl" className={CONSOLE_PAGE}>
        <ConsoleStyle />
        <ConsoleGlow />
        <div className="relative mx-auto flex min-h-[70vh] max-w-md flex-col items-center justify-center text-center">
          <AlertTriangle className="h-10 w-10 text-[#ff9f1c]" aria-hidden="true" />
          <h1 className="mt-3 font-display text-xl font-extrabold">
            {refusal === 'throttled' ? 'محاولات كتير على اللينك' : refusal === 'offline' ? 'مفيش نت، جرّب تاني' : 'اللينك ده مش شغال'}
          </h1>
          <p className="mt-2 text-[13px] leading-6 text-white/60">
            {refusal === 'throttled'
              ? 'استنى شوية وجرّب تاني، أو كلّم المحل يبعتلك لينك جديد.'
              : refusal === 'offline'
                ? 'اللينك زي ما هو، بس مفيش اتصال. جرّب تاني أول ما النت يرجع.'
                : 'اللينك ممكن يكون انتهى، أو الطلب اتسلّم، أو المحل لغاه. كلّمه يبعتلك لينك جديد.'}
          </p>
          {refusal === 'offline' && (
            <button type="button" onClick={() => void load()} className="mt-4 inline-flex items-center gap-2 rounded-full bg-[#8ee035] px-5 py-2.5 text-sm font-extrabold text-[#07170f]">
              <RefreshCw className="h-4 w-4" aria-hidden="true" />
              جرّب تاني
            </button>
          )}
        </div>
      </div>
    )
  }

  const mapHref = order.location?.lat && order.location?.lng
    ? `https://www.google.com/maps?q=${order.location.lat},${order.location.lng}`
    : order.customer_address
      ? `https://www.google.com/maps?q=${encodeURIComponent(order.customer_address)}`
      : null
  const collect = order.payment_method === 'vodafone_cash' ? 0 : Number(order.total_amount ?? 0)
  const paymentText = PAYMENT[order.payment_method ?? ''] ?? 'اتأكد من طريقة الدفع مع المحل'
  const done = Boolean(deliveredAt) || order.status === 'delivered'

  return (
    <div dir="rtl" className={CONSOLE_PAGE}>
      <ConsoleStyle />
      <ConsoleGlow />

      <div className="relative mx-auto w-full max-w-md pb-28">
        <header className="mb-4 flex items-center gap-3">
          <div className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-2xl bg-white p-1">
            {order.shop_logo
              ? <img src={order.shop_logo} alt="" className="h-full w-full object-contain" />
              : <span className="font-display text-lg text-[#5c6b60]">{order.shop_name.slice(0, 1)}</span>}
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-[11px] font-bold tracking-wide text-[#8ee035]">توصيل طلب</p>
            <h1 className="break-words font-display text-lg font-extrabold leading-tight">{order.shop_name}</h1>
          </div>
          <span dir="ltr" className="shrink-0 rounded-full border border-[#8ee035]/30 bg-[#8ee035]/15 px-2.5 py-1 font-mono text-[12px] font-bold text-[#c8f08a]">
            {order.display_code}
          </span>
        </header>

        {done && (
          <div className="mb-3 flex items-center gap-2 rounded-2xl border border-[#8ee035]/40 bg-[#8ee035]/15 px-4 py-3">
            <CheckCircle2 className="h-5 w-5 text-[#c8f08a]" aria-hidden="true" />
            <p className="text-[13px] font-bold text-[#c8f08a]">
              تم التسليم{deliveredAt ? ` الساعة ${new Date(deliveredAt).toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' })}` : ''}. شكرًا.
            </p>
          </div>
        )}

        <section className={`${PANEL} mb-3`}>
          <p className="text-[11px] font-bold text-white/50">العميل</p>
          <p className="mt-1 text-lg font-extrabold">{order.customer_name ?? 'بدون اسم'}</p>
          {order.customer_phone && (
            <a
              href={`tel:${order.customer_phone}`}
              className="mt-2 flex min-h-12 items-center justify-center gap-2 rounded-xl bg-[#8ee035] text-[15px] font-extrabold text-[#07170f] active:scale-[0.99]"
              dir="ltr"
            >
              <Phone className="h-4 w-4" aria-hidden="true" />
              {order.customer_phone}
            </a>
          )}
        </section>

        <section className={`${PANEL} mb-3`}>
          <p className="flex items-center gap-1.5 text-[11px] font-bold text-white/50">
            <Wallet className="h-3.5 w-3.5" aria-hidden="true" />
            المطلوب تحصيله
          </p>
          <p className="mt-1 font-display text-3xl font-extrabold text-[#ffcf8a]">
            {collect > 0 ? money(collect) : '٠ ج.م'}
          </p>
          <p className="mt-1 text-[12px] text-white/60">{paymentText}</p>
          <div className="mt-2 flex items-center justify-between border-t border-white/10 pt-2 text-[12px] text-white/50">
            <span>إجمالي الطلب {money(Number(order.total_amount ?? 0))}</span>
            {order.delivery_fee != null && <span>منه توصيل {money(Number(order.delivery_fee))}</span>}
          </div>
        </section>

        <section className={`${PANEL} mb-3`}>
          <p className="flex items-center gap-1.5 text-[11px] font-bold text-white/50">
            <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
            العنوان
          </p>
          <p className="mt-1 text-[14px] font-bold leading-6">{order.customer_address ?? 'مفيش عنوان مكتوب'}</p>
          {order.delivery_area && <p className="mt-0.5 text-[12px] text-white/50">{order.delivery_area}</p>}
          {mapHref && (
            <a
              href={mapHref}
              target="_blank"
              rel="noreferrer"
              className="mt-2 flex min-h-11 items-center justify-center gap-2 rounded-xl border border-[#8ee035]/40 bg-[#8ee035]/15 text-[13px] font-bold text-[#c8f08a]"
            >
              <MapPin className="h-4 w-4" aria-hidden="true" />
              افتح اللوكيشن
            </a>
          )}
        </section>

        <section className={PANEL}>
          <p className="text-[11px] font-bold text-white/50">الأصناف</p>
          <ul className="mt-2 flex flex-col gap-2">
            {order.items.map((item, index) => (
              <li key={`${item.name}-${index}`} className="flex items-start justify-between gap-2 border-b border-white/5 pb-2 last:border-0 last:pb-0">
                <div className="min-w-0">
                  <p className="text-[13.5px] font-bold">{item.name}</p>
                  <p className="text-[11.5px] text-white/50">
                    {item.size ? `${item.size} · ` : ''}× {item.quantity}
                  </p>
                  {item.notes && <p className="mt-0.5 text-[11.5px] text-[#ffcf8a]">{item.notes}</p>}
                </div>
                <span className="shrink-0 font-display text-[13px] text-white/70">{money(Number(item.subtotal ?? 0))}</span>
              </li>
            ))}
          </ul>
        </section>

        {note && <p className="mt-3 rounded-xl bg-[#3b1616] px-3 py-2 text-[12px] font-bold text-[#ffb4b4]">{note}</p>}
      </div>

      {!done && (
        <div className="fixed inset-x-0 bottom-0 border-t border-white/10 bg-[#07170f]/95 px-4 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] backdrop-blur">
          <div className="mx-auto max-w-md">
            {order.status === 'ready' && (
              <button
                type="button"
                onClick={() => void start()}
                disabled={busy}
                className="flex min-h-14 w-full items-center justify-center gap-2 rounded-2xl bg-[#8ee035] text-base font-extrabold text-[#07170f] active:scale-[0.99] disabled:opacity-50"
              >
                <Bike className="h-5 w-5" aria-hidden="true" />
                بدأت التوصيل
              </button>
            )}
            {order.status === 'on_the_way' && (
              <button
                type="button"
                onClick={() => void deliver()}
                disabled={busy}
                className="flex min-h-14 w-full items-center justify-center gap-2 rounded-2xl bg-[#8ee035] text-base font-extrabold text-[#07170f] active:scale-[0.99] disabled:opacity-50"
              >
                <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
                تم التسليم
              </button>
            )}
            {(order.status === 'new' || order.status === 'preparing') && (
              <p className="rounded-2xl border border-[#ff9f1c]/30 bg-[#ff9f1c]/10 px-4 py-3 text-center text-[13px] font-bold text-[#ffd7a1]">
                الطلب لسه بيتحضر في المحل. استنى لما يبقى جاهز.
              </p>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
