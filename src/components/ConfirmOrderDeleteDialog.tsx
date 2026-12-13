import { useEffect, useRef, useState } from 'react'
import { AlertTriangle, Check, Copy, Trash2, X } from 'lucide-react'
import { copyText } from '../lib/clipboard'
import { useOverlayLock } from '../lib/overlayLock'

type Props = {
  displayCode: string
  /** The delete is in flight; nothing else may be pressed meanwhile. */
  busy: boolean
  error: string | null
  onClose: () => void
  onConfirm: () => void
}

/**
 * The confirmation for deleting one finished order. The order's code sits at the top
 * as a tap-to-copy chip, and the delete stays locked until the same code is typed
 * back, so the confirmation still costs the same care as before: it just no longer
 * asks the phone to read a code out of a browser prompt and retype it.
 *
 * It is drawn in the console's own surface colours, so it reads the same in the
 * board's light and dark themes instead of being a dark card on a light board.
 */
export default function ConfirmOrderDeleteDialog({ displayCode, busy, error, onClose, onConfirm }: Props) {
  // The page behind does not scroll or take a drag while this is open.
  useOverlayLock()
  const [typed, setTyped] = useState('')
  const [copyState, setCopyState] = useState<'idle' | 'done' | 'failed'>('idle')
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    const timer = window.setTimeout(() => inputRef.current?.focus(), 60)
    return () => window.clearTimeout(timer)
  }, [])

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key === 'Escape' && !busy) onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [busy, onClose])

  const matches = typed.trim().toUpperCase() === displayCode.trim().toUpperCase()

  async function copyCode() {
    const copied = await copyText(displayCode)
    setCopyState(copied ? 'done' : 'failed')
    window.setTimeout(() => setCopyState('idle'), 2500)
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 px-3 pb-3 sm:items-center sm:pb-0" role="dialog" aria-modal="true" aria-labelledby="confirm-order-delete-title">
      <div className="w-full max-w-sm rounded-[22px] bg-white p-4 shadow-xl">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-2">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-clay-500" aria-hidden="true" />
            <h2 id="confirm-order-delete-title" className="font-display text-lg font-bold text-ink">حذف الطلب نهائيًا</h2>
          </div>
          <button type="button" onClick={onClose} disabled={busy} aria-label="إغلاق" className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-muted-50 hover:bg-paper-92 active:scale-95 disabled:opacity-40">
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <p className="mt-2 text-[13px] leading-6 text-muted-50">هتحذف الطلب نهائيًا ومش هينفع نرجّعه.</p>

        <button
          type="button"
          onClick={() => void copyCode()}
          aria-label={`انسخ كود الطلب ${displayCode}`}
          className="mt-3 flex w-full items-center justify-between gap-3 rounded-2xl border border-dashed border-brand-82 bg-brand-96 px-3 py-3 active:scale-[0.99]"
        >
          <span className="flex items-center gap-2 text-[11.5px] font-bold text-brand-strong">
            {copyState === 'done' ? <Check className="h-4 w-4" aria-hidden="true" /> : <Copy className="h-4 w-4" aria-hidden="true" />}
            {copyState === 'done' ? 'اتنسخ' : copyState === 'failed' ? 'المتصفح رفض النسخ' : 'دوس على الكود يتنسخ'}
          </span>
          <span dir="ltr" className="font-mono text-base font-extrabold tracking-wide text-ink">{displayCode}</span>
        </button>

        <label htmlFor="confirm-order-delete-code" className="mt-4 block text-[11.5px] font-bold text-muted-50">
          اكتب الكود زي ما هو عشان تأكد
        </label>
        <input
          id="confirm-order-delete-code"
          ref={inputRef}
          value={typed}
          onChange={(event) => setTyped(event.target.value)}
          dir="ltr"
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="characters"
          spellCheck={false}
          placeholder={displayCode}
          disabled={busy}
          className="mt-1 w-full rounded-xl border border-line bg-white px-3 py-2.5 font-mono text-base tracking-wide text-ink outline-none placeholder:text-muted-40 focus:border-brand disabled:opacity-60"
        />

        {typed.trim().length > 0 && !matches && (
          <p className="mt-1.5 text-[11px] font-bold text-clay-500">الكود مش مطابق لسه.</p>
        )}
        {copyState === 'failed' && (
          <p className="mt-1.5 text-[11px] font-bold text-muted-50">اكتبه بإيدك من فوق، أو من الكارت اللي ورا الرسالة.</p>
        )}
        {error && <p className="mt-2 rounded-xl bg-clay-500/10 px-3 py-2 text-[11.5px] font-bold text-clay-500">{error}</p>}

        <div className="mt-4 flex gap-2">
          <button
            type="button"
            onClick={onConfirm}
            disabled={!matches || busy}
            className="inline-flex h-11 flex-1 items-center justify-center gap-2 rounded-xl bg-clay-500 text-sm font-extrabold text-white active:scale-[0.99] disabled:opacity-40"
          >
            <Trash2 className="h-4 w-4" aria-hidden="true" />
            {busy ? 'بيتحذف...' : 'احذف الطلب'}
          </button>
          <button type="button" onClick={onClose} disabled={busy} className="h-11 flex-1 rounded-xl border border-line bg-white text-sm font-extrabold text-ink active:scale-[0.99] disabled:opacity-40">
            إلغاء
          </button>
        </div>
      </div>
    </div>
  )
}
