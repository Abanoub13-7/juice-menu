import { useCallback, useEffect, useState } from 'react'
import { Bell, BellOff, Loader2 } from 'lucide-react'
import { PUSH_MESSAGES_AR, disablePush, enablePush, onPushState, pushState, type PushState } from '../lib/push'
import { getActiveShopId } from '../lib/shop'

/**
 * The bell in the staff header: turn order notifications on or off for this device.
 *
 * It never guesses. A browser that blocks notifications gets told to allow them in
 * its own settings, and an iPhone that is not running as an installed app is told
 * that adding the site to the Home Screen comes first, because otherwise no push
 * would ever arrive and the button would look broken.
 */
export default function PushToggle({ className = '' }: { className?: string }) {
  const [state, setState] = useState<PushState>('checking')
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<string | null>(null)

  // The card on the orders page listens to the same answer, so enabling from either
  // place updates both without a reload.
  useEffect(() => {
    const off = onPushState(setState)
    void pushState().catch(() => undefined)
    return off
  }, [])

  const toggle = useCallback(async () => {
    if (busy) return
    setBusy(true)
    setNote(null)
    try {
      const next = state === 'subscribed' ? await disablePush() : await enablePush(getActiveShopId())
      setState(next)
      if (next === 'denied' || next === 'ios-install' || next === 'unsupported') setNote(PUSH_MESSAGES_AR[next])
      else if (next === 'subscribed') setNote(PUSH_MESSAGES_AR.subscribed)
      else if (next === 'off') setNote(PUSH_MESSAGES_AR.off)
    } catch (error) {
      setNote(error instanceof Error && error.message ? `مش عرفنا نفعّل التنبيهات: ${error.message}` : 'مش عرفنا نفعّل التنبيهات.')
    } finally {
      setBusy(false)
    }
  }, [busy, state])

  const on = state === 'subscribed'
  const label = state === 'checking' ? 'تنبيهات الطلبات: بنتأكد' : on ? 'تنبيهات الطلبات: شغّالة' : 'تنبيهات الطلبات: مقفولة'

  return (
    <>
      <button
        type="button"
        onClick={() => void toggle()}
        disabled={busy || state === 'checking'}
        aria-label={label}
        aria-pressed={on}
        title={label}
        className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full border transition sm:h-9 sm:w-9 ${
          on ? 'border-[#8ee035]/60 text-[#c8f08a]' : 'border-white/15 text-[#cfe3d3]'
        } ${className}`}
      >
        {busy || state === 'checking' ? (
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
        ) : on ? (
          <Bell className="h-4 w-4" aria-hidden="true" />
        ) : (
          <BellOff className="h-4 w-4" aria-hidden="true" />
        )}
      </button>
      {note && (
        <div
          role="status"
          className="fixed inset-x-3 bottom-3 z-[70] mx-auto max-w-md rounded-2xl border border-white/15 bg-[#07170f] px-3.5 py-3 text-[12.5px] font-bold leading-6 text-[#eef6ea] shadow-2xl"
        >
          <div className="flex items-start gap-2">
            <p className="flex-1">{note}</p>
            <button type="button" onClick={() => setNote(null)} className="shrink-0 rounded-lg px-2 py-0.5 text-[11px] font-bold text-[#9fb8a8]">
              تمام
            </button>
          </div>
        </div>
      )}
    </>
  )
}
