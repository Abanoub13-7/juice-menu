import { X } from 'lucide-react'
import { tablePhrase } from './console'
import { useOverlayLock } from '../lib/overlayLock'

/**
 * The last step before a lower table count removes tables.
 *
 * Saving a smaller count deletes every table above it, and a deleted table takes its
 * QR code with it: the code on the wall stops working. That cannot happen on a silent
 * save, so the page names the tables that would go and the ones it will keep because
 * someone is sitting at them.
 */
export default function TableCountDialog({
  count,
  remove,
  kept,
  busy,
  onCancel,
  onConfirm,
}: {
  count: number
  remove: number[]
  kept: number[]
  busy?: boolean
  onCancel: () => void
  onConfirm: () => void
}) {
  // The page behind does not scroll or take a drag while this is open.
  useOverlayLock()
  const list = (numbers: number[]) => numbers.map((n) => `طاولة ${n}`).join('، ')
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 px-3 pb-3 sm:items-center sm:pb-0">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="table-count-title"
        className="w-full max-w-sm rounded-[22px] bg-white p-4 shadow-xl"
      >
        <div className="flex items-start justify-between gap-3">
          <h2 id="table-count-title" className="font-display text-lg font-bold text-ink">
            تقليل العدد لـ {tablePhrase(count)}؟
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
          الطاولات دي هتتشال خالص، والكود بتاعها مش هيشتغل بعد كده: {list(remove)}.
        </p>
        {kept.length > 0 && (
          <p className="mt-2 text-[13px] leading-6 text-muted-50">
            و{list(kept)} هتفضل زي ما هي لأن فيه قعدة مفتوحة عليها دلوقتي.
          </p>
        )}

        <div className="mt-4 flex gap-2">
          <button
            type="button"
            onClick={onConfirm}
            disabled={busy}
            className="h-11 flex-1 rounded-xl bg-clay-500 text-sm font-extrabold text-white active:scale-[0.99] disabled:opacity-50"
          >
            {busy ? 'لحظة…' : `امسح ${list(remove)}`}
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
