import { useEffect, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { useShop, useShopPath } from '../context/ShopContext'
import { rememberCustomerOrder } from '../lib/customerOrderStorage'
import { readWallet, sendWalletReceipt, type WalletReservation } from '../lib/wallet'

export default function WalletPaymentPage() {
  const { id: shop, phone } = useShop()
  const path = useShopPath()
  const token = useLocation().hash.slice(1)
  const [row, setRow] = useState<WalletReservation | null>(null)
  const [loading, setLoading] = useState(true)
  const [retry, setRetry] = useState(0)
  const [err, setErr] = useState('')
  const [copy, setCopy] = useState('')
  const [busy, setBusy] = useState(false)
  const [deadline, setDeadline] = useState(0)
  const [now, setNow] = useState(() => performance.now())
  const expiry = Math.max(0, Math.ceil((deadline - now) / 1000))
  const shopPhone = (row?.shop_phone ?? phone ?? '').replace(/[^\d+]/g, '')
  const canCall = /^\+?\d{7,15}$/.test(shopPhone)

  useEffect(() => {
    let ignore = false
    setLoading(true)
    setErr('')
    setRow(null)
    const start = performance.now()
    const valid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(token)
    void (valid ? readWallet(shop, token) : Promise.resolve(null)).then(result => {
      if (ignore) return
      setRow(result)
      if (result) setDeadline(start + Math.max(0, Date.parse(result.pay_by) - Date.parse(result.server_time)))
      setNow(performance.now())
    }).catch(() => {
      if (!ignore) setErr('مقدرناش نفتح الحجز. اتأكد من النت وجرّب تاني. لو حوّلت، ما تحوّلش تاني.')
    }).finally(() => { if (!ignore) setLoading(false) })
    return () => { ignore = true }
  }, [shop, token, retry])

  useEffect(() => {
    const timer = window.setInterval(() => setNow(performance.now()), 250)
    const wake = () => { setNow(performance.now()); setRetry(n => n + 1) }
    window.addEventListener('pageshow', wake)
    return () => { clearInterval(timer); window.removeEventListener('pageshow', wake) }
  }, [])

  async function submit(file: File | undefined) {
    if (busy || !file) return

    setBusy(true)
    setErr('')
    try {
      const next = await sendWalletReceipt(shop, token, file)
      setRow(next)
      if (next.order_token && next.display_code && next.created_at) rememberCustomerOrder({
        public_token: next.order_token, display_code: next.display_code, created_at: next.created_at,
      })
    } catch {
      setErr('مش متأكدين إن الصورة وصلت. جرّب ترفع نفس الإيصال تاني. ما تحوّلش فلوس تاني.')
    } finally { setBusy(false) }
  }

  async function copyText(value: string, label: string) {
    try { await navigator.clipboard.writeText(value); setCopy(label) }
    catch { setCopy('النسخ التلقائي مش متاح. حدّد الرقم وانسخه.') }
  }

  const pay = Boolean(row?.recipient && expiry && !row.receipt_received)
  return <div className="min-h-screen bg-[#fbfaf6]"><main dir="rtl" className="mx-auto flex max-w-md flex-col gap-4 px-4 py-7 text-[#20352a]">
    <h1 className="font-display text-2xl font-bold">حجز فودافون كاش</h1>
    {loading ? <p>بنتأكد من الحجز...</p> : !row && !err ? <p>الحجز مش متاح أو فاتت مهلة رفع الإيصال. لو حوّلت، كلّم المحل ومعاك رقم الحجز والإيصال. ما تحوّلش تاني.</p> : null}
    {row && <>
      <div className="rounded-2xl border border-line bg-white p-4">
        <p className="text-sm font-bold">رقم الحجز</p>
        <p dir="ltr" className="break-all text-start font-mono text-xs">{row.code}</p>
        <button className="mt-2 min-h-9 text-sm font-bold text-brand-strong underline" onClick={() => void copyText(row.code, 'رقم الحجز اتنسخ')}>انسخ رقم الحجز</button>
      </div>
      {pay && row.recipient ? <section className="space-y-2 rounded-2xl border border-line bg-white p-4">
        <p className="font-bold">المبلغ المطلوب: <bdi>{Number(row.total).toFixed(2)} {row.currency || 'ج.م'}</bdi></p>
        <p>رقم التحويل: <bdi className="font-mono font-bold">{row.recipient}</bdi>{' '}
          <button className="min-h-9 font-bold text-brand-strong underline" onClick={() => void copyText(row.recipient!, 'رقم التحويل اتنسخ')}>انسخ الرقم</button>
        </p>
        <p className="text-sm">آخر وقت للتحويل: {new Date(row.pay_by).toLocaleString('ar-EG', { timeZone: 'Africa/Cairo', dateStyle: 'medium', timeStyle: 'short' })} بتوقيت القاهرة</p>
        <p className="text-sm font-bold">فاضل <bdi>{Math.floor(expiry / 60)}:{String(expiry % 60).padStart(2, '0')}</bdi></p>
      </section> : !row.receipt_received ? <p className="rounded-xl bg-amber-100 p-3 text-sm text-amber-900">مهلة التحويل خلصت. ما تحوّلش دلوقتي. لو حوّلت قبل كده، ارفع نفس الإيصال هنا.</p> : null}
      {row.receipt_received ? <>
        {row.conversion_failed
          ? <p role="status" className="rounded-xl bg-amber-100 p-3 font-bold text-amber-900">الإيصال وصل واتحفظ، بس الطلب ماتسجلش عند المحل. كلّم المحل برقم الحجز ده ومعاك صورة التحويل. ما تحوّلش تاني.</p>
          : <p role="status" className="rounded-xl bg-brand-94 p-3 font-bold text-brand-strong">الإيصال وصل للمحل للمراجعة. ما تحوّلش تاني.</p>}
        {row.order_token && <Link className="font-bold text-brand-strong underline" to={path(`order/${row.order_token}`)}>تابع الطلب</Link>}
      </> : <>
        <p className="text-sm">لو المحل رفض الطلب أو التحويل، اتصل بالمحل واحتفظ بالإيصال.</p>
        <label className="rounded-xl border border-line bg-white p-3 text-sm font-bold">
          {busy ? 'بنرفع الإيصال...' : 'حوّلت بالفعل؟ ارفع صورة الإيصال'}
          <span className="mt-2 block min-h-9 cursor-pointer rounded-lg border border-line px-3 py-2 text-brand-strong">اختار صورة</span>
          <input className="sr-only" type="file" accept="image/jpeg,image/png,image/webp" disabled={busy} onChange={event => {
            const file = event.target.files?.[0]
            event.target.value = ''
            void submit(file)
          }} />
        </label>
        <p className="text-xs">تقدر ترجع لنفس الرابط وترفع الإيصال خلال ٣٠ يوم من الحجز. بعد كده كلّم المحل ومعاك رقم الحجز والإيصال.</p>
      </>}
    </>}
    {err && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-800">{err}</p>}
    {err && !row && <button onClick={() => setRetry(n => n + 1)} className="min-h-10 font-bold text-brand-strong">جرّب تاني</button>}
    {copy && <p role="status" className="text-sm">{copy}</p>}
    {canCall && <a className="font-bold text-brand-strong underline" href={`tel:${shopPhone}`}>اتصل بالمحل <bdi>{shopPhone}</bdi></a>}
    <Link to={path()} className="text-sm font-bold text-brand-strong underline">رجوع للمنيو</Link>
  </main></div>
}
