import { useCallback, useEffect, useState } from 'react'
import { Bell, BellRing, Loader2, BellOff } from 'lucide-react'
import { PANEL } from './console'
import { getActiveShopId } from '../lib/shop'
import { PUSH_MESSAGES_AR, disablePush, enablePush, onPushState, pushState, type PushState } from '../lib/push'

/**
 * Turn order notifications on for this phone, from the page they belong to.
 *
 * The bell in the header does the same thing; this card is where the state is
 * explained in full, because a permission the browser has already blocked, or an
 * iPhone that is not running the installed app, cannot be fixed from a small icon.
 */
export default function PushSetupCard() {
  const [state, setState] = useState<PushState>('checking')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // The bell in the header listens to the same answer, so enabling from either place
  // updates both without a reload.
  useEffect(() => {
    const off = onPushState(setState)
    void pushState().catch(() => undefined)
    return off
  }, [])

  const toggle = useCallback(async () => {
    if (busy) return
    setBusy(true)
    setError(null)
    try {
      setState(state === 'subscribed' ? await disablePush() : await enablePush(getActiveShopId()))
    } catch (err) {
      setError(err instanceof Error && err.message ? `مش عرفنا نفعّل التنبيهات: ${err.message}` : 'مش عرفنا نفعّل التنبيهات.')
    } finally {
      setBusy(false)
    }
  }, [busy, state])

  const on = state === 'subscribed'
  const blocked = state === 'denied' || state === 'ios-install' || state === 'unsupported'
  const Icon = on ? BellRing : BellOff

  return (
    <section className={`${PANEL} mb-3`}>
      <div className="flex items-start gap-3">
        <span className={`mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${on ? 'bg-[#8ee035]/15 text-[#b9ef7a]' : 'bg-white/[0.06] text-white/45'}`}>
          <Icon className="h-5 w-5" aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-[13.5px] font-extrabold text-white">تنبيهات الطلبات على الموبايل</p>
          <p className={`mt-1 text-[12px] font-bold leading-6 ${blocked ? 'text-[#ffcf8a]' : 'text-white/50'}`}>
            {PUSH_MESSAGES_AR[state]}
          </p>
          {error && <p className="mt-1 text-[12px] font-bold leading-6 text-[#ff9f1c]">{error}</p>}
          <p className="mt-1.5 text-[11.5px] leading-6 text-white/40">
            صوت التنبيه والاهتزاز من إعدادات الموبايل نفسه مش من الموقع: أندرويد ← الإعدادات ← التطبيقات ← كروم ← الإشعارات ← الموقع ده، ومن هناك تغيّر الصوت والاهتزاز.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void toggle()}
          disabled={busy || state === 'checking' || state === 'unsupported'}
          className={`inline-flex min-h-10 shrink-0 items-center justify-center gap-1.5 rounded-xl px-3 text-[12px] font-bold transition disabled:opacity-50 ${
            on ? 'border border-white/15 text-[#cfe3d3]' : 'bg-[#8ee035] text-[#07170f]'
          }`}
        >
          {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Bell className="h-4 w-4" aria-hidden="true" />}
          {on ? 'اقفل' : 'فعّل'}
        </button>
      </div>
    </section>
  )
}
