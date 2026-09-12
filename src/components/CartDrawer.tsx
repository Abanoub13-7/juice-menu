import { useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Minus, Plus, Trash2, X } from 'lucide-react'
import { useCart } from '../context/CartContext'
import { createOrder, OrderError } from '../lib/orders'
import { isSupabaseConfigured } from '../lib/supabase'

interface CartDrawerProps {
  onClose: () => void
}

export default function CartDrawer({ onClose }: CartDrawerProps) {
  const { lines, subtotal, incrementLine, decrementLine, removeLine, clearCart } = useCart()
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const submitLock = useRef(false)
  const navigate = useNavigate()

  async function handleConfirm() {
    if (submitLock.current) return
    submitLock.current = true
    setError(null)
    setSubmitting(true)
    try {
      const order = await createOrder(lines)
      clearCart()
      onClose()
      navigate(`/order/${order.public_token}`)
    } catch (err) {
      setError(err instanceof OrderError ? err.userMessage : 'حدث خطأ غير متوقع، برجاء المحاولة مرة أخرى')
    } finally {
      setSubmitting(false)
      submitLock.current = false
    }
  }

  return (
    <div role="dialog" aria-modal="true" aria-label="مراجعة الطلب" className="fixed inset-0 z-40 flex flex-col bg-teal-900">
      <div className="flex items-center justify-between border-b border-white/10 px-4 py-3">
        <h2 className="font-display text-lg text-gold-300">طلبك</h2>
        <button
          type="button"
          onClick={onClose}
          aria-label="إغلاق"
          className="flex h-9 w-9 items-center justify-center rounded-full text-cream/70 hover:bg-teal-800 active:scale-95"
        >
          <X className="h-5 w-5" aria-hidden="true" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto px-4 py-3">
        {lines.length === 0 ? (
          <p className="mt-10 text-center text-sm text-cream/50">السلة فارغة، اختر منتجًا من المنيو</p>
        ) : (
          <div className="flex flex-col gap-2">
            {lines.map((line) => (
              <div
                key={line.key}
                className="flex items-center justify-between gap-3 rounded-xl bg-teal-800/60 px-3.5 py-3 border border-white/5"
              >
                <div className="min-w-0 flex-1">
                  <p className="font-bold text-[14px] text-cream truncate">{line.productName}</p>
                  <p className="text-[12px] text-gold-300/80">
                    {line.sizeLabel} · {line.unitPrice} ج.م
                  </p>
                </div>

                <div className="flex items-center rounded-full bg-teal-950/50 border border-white/10 shrink-0">
                  <button
                    type="button"
                    onClick={() => decrementLine(line.key)}
                    aria-label="إنقاص الكمية"
                    className="flex h-8 w-8 items-center justify-center text-cream/80 active:scale-90"
                  >
                    <Minus className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                  <span className="w-5 text-center text-sm font-bold text-cream">{line.quantity}</span>
                  <button
                    type="button"
                    onClick={() => incrementLine(line.key)}
                    aria-label="زيادة الكمية"
                    className="flex h-8 w-8 items-center justify-center text-cream/80 active:scale-90"
                  >
                    <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>

                <p className="w-14 shrink-0 text-end text-sm font-extrabold text-gold-200">
                  {line.unitPrice * line.quantity}
                </p>

                <button
                  type="button"
                  onClick={() => removeLine(line.key)}
                  aria-label={`إزالة ${line.productName}`}
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-clay-500/80 hover:bg-clay-500/10 active:scale-90"
                >
                  <Trash2 className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {lines.length > 0 && (
        <div className="border-t border-white/10 bg-teal-950/60 px-4 py-4">
          {!isSupabaseConfigured && (
            <p className="mb-2 rounded-lg bg-clay-500/15 px-3 py-2 text-[12.5px] text-clay-500/90 text-center">
              الطلبات غير متاحة الآن — لم يتم ربط قاعدة البيانات بعد
            </p>
          )}
          {error && (
            <p className="mb-2 rounded-lg bg-clay-500/15 px-3 py-2 text-[12.5px] text-clay-500/90 text-center">
              {error}
            </p>
          )}
          <div className="flex items-center justify-between mb-3">
            <span className="text-sm text-cream/70">الإجمالي</span>
            <span className="font-display text-xl text-gold-300">{subtotal} ج.م</span>
          </div>
          <button
            type="button"
            onClick={handleConfirm}
            disabled={submitting || !isSupabaseConfigured}
            className="w-full rounded-full bg-gold-400 py-3.5 text-center font-bold text-teal-950 transition-colors hover:bg-gold-300 active:scale-[0.98] disabled:opacity-40"
          >
            {submitting ? 'جارِ إرسال الطلب...' : 'تأكيد الطلب'}
          </button>
        </div>
      )}
    </div>
  )
}
