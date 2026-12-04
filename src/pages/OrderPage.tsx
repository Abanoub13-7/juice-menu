import { useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { useLocation, useNavigate, useParams } from 'react-router-dom'
import { Download } from 'lucide-react'
import { getOrderByToken, subscribeToOrder, OrderError } from '../lib/orders'
import type { OrderWithItems } from '../types/order'
import StatusBadge from '../components/StatusBadge'
import { useStoreConfig } from '../context/ShopContext'
import { isSupabaseConfigured } from '../lib/supabase'
import { ORDER_STATUS_LABELS_AR, ORDER_STATUS_SEQUENCE } from '../types/order'
import { forgetCustomerOrder, getActiveCustomerOrderToken, setActiveCustomerOrderToken } from '../lib/customerOrderStorage'
import { useShopPath } from '../context/ShopContext'

export default function OrderPage() {
  const p = useShopPath()
  const storeConfig = useStoreConfig()
  const location = useLocation()
  const navigate = useNavigate()
  const { token: urlToken } = useParams()
  const locationToken = (location.state as { token?: string } | null)?.token
  const token = urlToken ?? locationToken ?? getActiveCustomerOrderToken()
  const [order, setOrder] = useState<OrderWithItems | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [retryKey, setRetryKey] = useState(0)

  useEffect(() => {
    if (!token) {
      setLoading(false)
      setError('رابط الطلب غير صالح')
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
          setError('لم يتم العثور على هذا الطلب، أو انتهت مدة متابعة الطلب (24 ساعة)')
        } else {
          setOrder(found)
          unsubscribe = subscribeToOrder(orderToken, setOrder)
        }
      } catch (err) {
        setError(err instanceof OrderError ? err.userMessage : 'تعذر تحميل الطلب')
      } finally {
        setLoading(false)
      }
    }

    load()
    return () => unsubscribe?.()
  }, [retryKey, token])


  if (!isSupabaseConfigured) {
    return (
      <CenteredMessage>
        الطلبات غير متاحة الآن — لم يتم ربط قاعدة البيانات بعد. راجع ملف README لإعداد Supabase.
      </CenteredMessage>
    )
  }

  if (loading) return <CenteredMessage>جارِ تحميل الطلب...</CenteredMessage>
  if (error || !order) {
    return (
      <CenteredMessage>
        <p>{error ?? 'لم يتم العثور على هذا الطلب'}</p>
        <button type="button" onClick={() => navigate(p())} className="mt-3 rounded-full border border-[#e8e0d2] px-4 py-2 text-sm font-bold">العودة للمنيو</button>
        {error && (
          <button
            type="button"
            onClick={() => setRetryKey((key) => key + 1)}
            className="mt-3 rounded-full bg-gold-400 px-4 py-2 text-sm font-bold text-teal-950"
          >
            المحاولة مرة أخرى
          </button>
        )}
      </CenteredMessage>
    )
  }

  return (
    <div className="min-h-screen flex flex-col items-center bg-[#fbfaf6] px-4 py-8 text-[#20352a] print:py-2">
      <div className="w-full max-w-md">
        <div className="text-center mb-6 print:mb-3">
          <p className="font-display text-2xl font-bold text-[#2f805e]">{order.shop?.name_ar ?? storeConfig.nameAr}</p>
          <p className="text-[11px] text-[#8a9187] print:text-black">{order.shop?.name_en ?? storeConfig.nameEn}</p>
        </div>

        <div className="rounded-[24px] bg-white border border-[#e8e0d2] p-5 mb-4 shadow-sm print:border-black print:bg-white print:text-black">
          <div className="flex items-center justify-between mb-3">
            <div>
              <p className="text-[11px] text-[#8a9187] print:text-black">رقم الطلب</p>
              <p dir="ltr" className="font-mono font-bold text-lg text-[#20352a] print:text-black">
                {order.display_code}
              </p>
            </div>
            <div className="print:hidden">
              <StatusBadge status={order.status} large />
            </div>
          </div>

          <div className="mb-4 grid grid-cols-4 gap-1 print:hidden" aria-label="مراحل الطلب">
            {ORDER_STATUS_SEQUENCE.map((status, index) => {
              const currentIndex = ORDER_STATUS_SEQUENCE.indexOf(order.status)
              const complete = index <= currentIndex
              return (
                <div key={status} className="relative text-center">
                  {index > 0 && <span className={`absolute left-1/2 right-1/2 top-2 h-0.5 -translate-x-1/2 ${complete ? 'bg-[#2f805e]' : 'bg-[#e8e0d2]'}`} aria-hidden="true" />}
                  <span className={`relative z-10 mx-auto block h-4 w-4 rounded-full border-2 ${complete ? 'border-[#2f805e] bg-[#2f805e]' : 'border-[#d7d2c8] bg-white'}`} aria-hidden="true" />
                  <span className={`mt-1 block text-[10px] leading-tight ${complete ? 'font-bold text-[#2f805e]' : 'text-[#8a9187]'}`}>{ORDER_STATUS_LABELS_AR[status]}</span>
                </div>
              )
            })}
          </div>

          <div className="flex flex-col gap-2 border-t border-[#e8e0d2] pt-3 print:border-black">
            {order.items.map((item) => (
              <div key={item.id} className="flex items-start justify-between gap-3 text-sm">
                <div className="min-w-0 flex-1 break-words text-[#20352a] print:text-black">
                  {item.product_name_snapshot} <span className="text-[#8a9187] print:text-black">({item.size})</span>
                  {item.addons?.length > 0 && <p className="mt-1 text-xs leading-5 text-[#2f805e] print:text-black"><span className="font-bold">الإضافات: </span>{item.addons.map((addon) => addon.name + ' (+' + addon.price + ' ج.م)').join('، ')}</p>}
                  {item.notes && <p className="mt-1 text-xs leading-5 text-[#687268] print:text-black"><span className="font-bold">ملاحظات: </span>{item.notes}</p>}
                </div>
                <span className="shrink-0 text-end text-[#687268] print:text-black">
                  {item.quantity} × {Number(item.unit_price) + Number(item.addons_total ?? 0)} = {item.subtotal} ج.م
                </span>
              </div>
            ))}
          </div>

          <div className="flex items-center justify-between border-t border-[#e8e0d2] mt-3 pt-3 print:border-black">
            <span className="font-bold text-[#20352a] print:text-black">الإجمالي</span>
            <span className="font-display text-xl text-[#2f805e] print:text-black">{order.total_amount} ج.م</span>
          </div>

          <p className="mt-2 text-[11px] text-[#8a9187] print:text-black">
            {new Date(order.created_at).toLocaleString('ar-EG')}
          </p>
        </div>

        <div className="print:hidden">
          <div className="flex gap-2 mt-4">
            <button
              type="button"
              onClick={() => window.print()}
              className="w-full flex items-center justify-center gap-1.5 rounded-full bg-white border border-[#e8e0d2] py-2.5 text-sm font-bold text-[#20352a] active:scale-95"
            >
              <Download className="h-4 w-4" />
              طباعة / حفظ PDF
            </button>
          </div>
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
