import { useEffect, useRef } from 'react'
import { Link } from 'react-router-dom'
import { ChevronLeft, Clock3, X } from 'lucide-react'
import { useCart } from '../context/CartContext'
import { useShopPath } from '../context/ShopContext'
import { setActiveCustomerOrderToken, type StoredCustomerOrder } from '../lib/customerOrderStorage'
import { orderStatusLabel, type OrderStatus } from '../types/order'
import { useLanguage } from '../lib/language'

interface PreviousOrdersPanelProps {
  orders: StoredCustomerOrder[]
  statuses: Record<string, OrderStatus | 'loading' | 'unavailable'>
  onClose: () => void
}

/**
 * The orders this visitor placed recently, opened from the small pill under the category
 * chips instead of owning a card on the first screen.
 *
 * It is a bottom sheet, not a full screen: the list is short and the menu behind it is
 * still the page the visitor came for. The sheet sits above the floating cart bar when the
 * cart has something in it, so the two never overlap, and it never reaches the sticky
 * header or the category chips. Escape and a tap outside both close it; focus goes to the
 * close button on open and back to the pill that opened it on close.
 */
export default function PreviousOrdersPanel({ orders, statuses, onClose }: PreviousOrdersPanelProps) {
  const { t, lang } = useLanguage()
  const p = useShopPath()
  const { itemCount } = useCart()
  const closeRef = useRef<HTMLButtonElement | null>(null)

  useEffect(() => {
    closeRef.current?.focus()
  }, [])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.stopPropagation()
      onClose()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose])

  // The cart bar is inset-x-4 bottom-4 and about 56px tall; leaving 88px under the sheet
  // keeps the sheet's last row clear of it while the bar stays visible.
  const bottom = itemCount > 0 ? 88 : 0

  return (
    <div className="fixed inset-0 z-40">
      <button
        type="button"
        aria-label={t('close')}
        tabIndex={-1}
        onClick={onClose}
        className="absolute inset-0 h-full w-full cursor-default bg-black/40"
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t('previousOrdersLabel')}
        style={{ bottom }}
        className="absolute inset-x-0 mx-auto flex max-h-[60vh] w-full max-w-2xl flex-col overflow-hidden rounded-t-[22px] border border-line bg-white shadow-2xl"
      >
        <div className="flex items-center gap-3 border-b border-paper-92 px-4 py-3">
          <div className="min-w-0 flex-1">
            <h2 className="font-bold text-ink">{t('previousOrders')}</h2>
            <p className="mt-0.5 text-xs text-muted-50">{t('previousOrdersHint')}</p>
          </div>
          <span className="rounded-full bg-paper-95 px-2.5 py-1 text-xs font-bold text-muted">{orders.length}</span>
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            aria-label={t('close')}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-muted-43 hover:bg-paper-92 active:scale-95"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>
        <div className="min-h-0 flex-1 divide-y divide-paper-92 overflow-y-auto">
          {orders.map((entry) => {
            const status = statuses[entry.token]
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
    </div>
  )
}
