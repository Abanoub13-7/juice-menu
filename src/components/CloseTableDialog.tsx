import { X } from 'lucide-react'

/**
 * The last step before a table is closed.
 *
 * Closing a table cuts off everyone sitting at it: their page stops taking
 * orders until someone scans the card again. That is too much to hang on a
 * single tap on a small ×, so the tap opens this and names the table.
 */
export default function CloseTableDialog({
  tableNumber,
  busy,
  onCancel,
  onConfirm,
}: {
  tableNumber: number
  busy?: boolean
  onCancel: () => void
  onConfirm: () => void
}) {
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
            إغلاق طاولة {tableNumber}؟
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
          اللي قاعدين على الطاولة دي مش هيقدروا يطلبوا تاني، إلا لما حد يمسح الكود من جديد. الطلبات اللي اتعملت بتفضل زي ما هي.
        </p>

        <div className="mt-4 flex gap-2">
          <button
            type="button"
            onClick={onConfirm}
            disabled={busy}
            className="h-11 flex-1 rounded-xl bg-clay-500 text-sm font-extrabold text-white active:scale-[0.99] disabled:opacity-50"
          >
            {busy ? 'جارٍ الإغلاق…' : `إغلاق طاولة ${tableNumber}`}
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
