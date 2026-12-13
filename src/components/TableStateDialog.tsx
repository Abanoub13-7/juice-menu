import { X } from 'lucide-react'
import { useOverlayLock } from '../lib/overlayLock'

/**
 * The last step before a table is opened or closed.
 *
 * Closing cuts off everyone sitting at that table until staff open it again, so
 * that is too much to hang on a single tap: the tap opens this and names the
 * table, in both directions.
 */
export default function TableStateDialog({
  tableNumber,
  mode,
  busy,
  onCancel,
  onConfirm,
}: {
  tableNumber: number
  mode: 'open' | 'close'
  busy?: boolean
  onCancel: () => void
  onConfirm: () => void
}) {
  // The page behind does not scroll or take a drag while this is open.
  useOverlayLock()
  const closing = mode === 'close'
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 px-3 pb-3 sm:items-center sm:pb-0">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="close-table-title"
        className="w-full max-w-sm rounded-[22px] bg-white p-4 shadow-xl"
      >
        <div className="flex items-start justify-between gap-3">
          <h2 id="close-table-title" className="font-display text-lg font-bold text-ink">
            {closing ? `إغلاق طاولة ${tableNumber}؟` : `فتح طاولة ${tableNumber}؟`}
          </h2>
          <button
            type="button"
            onClick={onCancel}
            aria-label="رجوع"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-muted-50 hover:bg-paper-92 active:scale-95"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <p className="mt-2 text-[13px] leading-6 text-muted-50">
          {closing
            ? 'اللي قاعدين على الطاولة دي مش هيقدروا يطلبوا تاني، والكود مش هيفتح طلب إلا لما حد يفتحها من هنا. الطلبات اللي اتعملت بتفضل زي ما هي.'
            : 'الطاولة هتبقى مفتوحة، وأي حد يمسح الكود بتاعها هيقدر يطلب.'}
        </p>

        <div className="mt-4 flex gap-2">
          <button
            type="button"
            onClick={onConfirm}
            disabled={busy}
            className={`h-11 flex-1 rounded-xl text-sm font-extrabold text-white active:scale-[0.99] disabled:opacity-50 ${closing ? 'bg-clay-500' : 'bg-brand'}`}
          >
            {busy ? 'لحظة…' : closing ? `إغلاق طاولة ${tableNumber}` : `فتح طاولة ${tableNumber}`}
          </button>
          <button
            type="button"
            onClick={onCancel}
            disabled={busy}
            className="h-11 flex-1 rounded-xl border border-line bg-white text-sm font-extrabold text-ink active:scale-[0.99] disabled:opacity-50"
          >
            رجوع
          </button>
        </div>
      </div>
    </div>
  )
}
