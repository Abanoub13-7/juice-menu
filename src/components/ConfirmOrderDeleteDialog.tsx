import { useEffect, useRef, useState } from 'react'
import { AlertTriangle, Check, Copy, Trash2, X } from 'lucide-react'
import { copyText } from '../lib/clipboard'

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
 */
export default function ConfirmOrderDeleteDialog({ displayCode, busy, error, onClose, onConfirm }: Props) {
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
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4" role="dialog" aria-modal="true" aria-labelledby="confirm-order-delete-title">
      <div className="w-full max-w-sm rounded-[22px] border border-white/10 bg-[#0d2417] p-5 text-[#eef6ea] shadow-2xl">
        <div className="mb-2 flex items-start justify-between gap-3">
          <div className="flex items-start gap-2">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-[#ff9b9b]" aria-hidden="true" />
            <h2 id="confirm-order-delete-title" className="font-display text-base font-bold text-[#eef6ea]">حذف الطلب نهائيًا</h2>
          </div>
          <button type="button" onClick={onClose} disabled={busy} aria-label="إغلاق" className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-white/15 text-[#eef6ea]/60 disabled:opacity-40">
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <p className="text-[12.5px] leading-6 text-[#eef6ea]/70">هتحذف الطلب نهائيًا ومش هينفع نرجّعه.</p>

        <button
          type="button"
          onClick={() => void copyCode()}
          aria-label={`انسخ كود الطلب ${displayCode}`}
          className="mt-3 flex w-full items-center justify-between gap-3 rounded-2xl border border-dashed border-[#8ee035]/40 bg-[#8ee035]/10 px-3 py-3 transition active:scale-[0.99]"
        >
          <span className="flex items-center gap-2 text-[11px] font-bold text-[#c8f08a]">
            {copyState === 'done' ? <Check className="h-4 w-4" aria-hidden="true" /> : <Copy className="h-4 w-4" aria-hidden="true" />}
            {copyState === 'done' ? 'اتنسخ' : copyState === 'failed' ? 'المتصفح رفض النسخ' : 'دوس على الكود يتنسخ'}
          </span>
          <span dir="ltr" className="font-mono text-base font-extrabold tracking-wide text-[#eef6ea]">{displayCode}</span>
        </button>

        <label htmlFor="confirm-order-delete-code" className="mt-4 block text-[11.5px] font-bold text-[#eef6ea]/60">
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
          className="mt-1 w-full rounded-xl border border-white/15 bg-white/[0.06] px-3 py-2.5 font-mono text-base tracking-wide text-[#eef6ea] outline-none placeholder:text-[#eef6ea]/25 focus:border-[#8ee035] disabled:opacity-60"
        />

        {typed.trim().length > 0 && !matches && (
          <p className="mt-1.5 text-[11px] font-bold text-[#ffb4b4]">الكود مش مطابق لسه.</p>
        )}
        {copyState === 'failed' && (
          <p className="mt-1.5 text-[11px] font-bold text-[#eef6ea]/50">اكتبه بإيدك من فوق، أو من الكارت اللي ورا الرسالة.</p>
        )}
        {error && <p className="mt-2 rounded-xl bg-[#ff6b6b]/15 px-3 py-2 text-[11.5px] font-bold text-[#ffb4b4]">{error}</p>}

        <div className="mt-4 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={onConfirm}
            disabled={!matches || busy}
            className="inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-full bg-[#c0392b] px-4 text-sm font-bold text-white transition disabled:opacity-40"
          >
            <Trash2 className="h-4 w-4" aria-hidden="true" />
            {busy ? 'بيتحذف...' : 'احذف الطلب'}
          </button>
          <button type="button" onClick={onClose} disabled={busy} className="min-h-11 rounded-full border border-white/15 px-4 text-sm font-bold text-[#eef6ea]/70 disabled:opacity-40">
            إلغاء
          </button>
        </div>
      </div>
    </div>
  )
}
