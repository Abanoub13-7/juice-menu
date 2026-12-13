import { useCallback, useEffect, useState } from 'react'
import { Loader2, Volume2, VolumeX } from 'lucide-react'
import { PUSH_MESSAGES_AR, disablePush, enablePush, onPushState, pushState, type PushState } from '../lib/push'
import { getActiveShopId } from '../lib/shop'
import { alertSoundOn, onAlertSoundChange, setAlertSound, unlockAlertSound } from '../lib/alertSound'

/**
 * The one alert control in the staff header: the speaker icon.
 *
 * One tap turns the alert sound on and asks the browser for notification permission in
 * the same gesture, because a person who wants to hear an order wants both. Tapping it
 * again silences the device: the sound goes off and the push subscription is removed.
 *
 * It never guesses. A browser that blocked notifications, or an iPhone that is not
 * running the installed app, is told so instead of looking broken: the tooltip and the
 * spoken label carry the short version, and a tap on a blocked device answers with the
 * one fix in a small notice. There is no card anywhere for it.
 */
export default function DeviceAlertsButton({ className = '', asSwitch = false }: { className?: string; asSwitch?: boolean }) {
  const [push, setPush] = useState<PushState>('checking')
  const [sound, setSound] = useState(alertSoundOn)
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<string | null>(null)

  useEffect(() => {
    const off = onPushState(setPush)
    void pushState().catch(() => undefined)
    return off
  }, [])

  useEffect(() => onAlertSoundChange(setSound), [])

  const fullyOn = sound && push === 'subscribed'

  const toggle = useCallback(async () => {
    if (busy) return
    setBusy(true)
    setNote(null)
    try {
      if (fullyOn) {
        // Off is one action too: silence this device and stop its notifications.
        setAlertSound(false)
        setPush(await disablePush())
        return
      }
      setAlertSound(true)
      unlockAlertSound()
      const next = await enablePush(getActiveShopId())
      setPush(next)
      if (next !== 'subscribed') setNote(PUSH_MESSAGES_AR[next] ?? null)
    } catch (error) {
      setNote(error instanceof Error && error.message ? `مش عرفنا نفعّل التنبيهات: ${error.message}` : 'مش عرفنا نفعّل التنبيهات.')
    } finally {
      setBusy(false)
    }
  }, [busy, fullyOn])

  // One line, and the fix when the device itself is in the way.
  const label = push === 'checking'
    ? 'تنبيهات الطلبات: بنتأكد'
    : fullyOn
      ? 'صوت التنبيهات شغّال والتنبيهات مفعّلة — اضغط للكتم'
      : push === 'denied'
        ? 'الإشعارات مقفولة من إعدادات المتصفح للموقع ده — اضغط للتفعيل، ولو فضلت مقفولة اسمح بالإشعارات من إعدادات الموقع'
        : push === 'ios-install'
          ? 'على الآيفون التنبيهات بتحتاج الموقع مضاف للشاشة الرئيسية — اضغط للتفعيل'
          : sound
            ? 'الصوت شغّال، والتنبيهات مقفولة — اضغط للتفعيل'
            : 'التنبيهات مقفولة على الجهاز ده — اضغط للتفعيل'

  const stateWord = busy || push === 'checking' ? '...' : fullyOn ? 'مفعّل' : 'مكتوم'

  return (
    <>
      {asSwitch && (
        <button
          type="button"
          onClick={() => void toggle()}
          disabled={busy}
          role="switch"
          aria-checked={fullyOn}
          aria-label={label}
          className="flex min-h-11 items-center gap-3 rounded-xl px-1"
        >
          <span className="text-[12.5px] font-bold text-[#9fb8a8]">{stateWord}</span>
          <span className={`relative h-6 w-11 shrink-0 rounded-full border transition ${fullyOn ? 'border-[#5aa61e] bg-[#8ee035]' : 'border-[#9fb8a8] bg-[#dbe4da]'}`}>
            <span className={`absolute top-[1px] h-5 w-5 rounded-full bg-white shadow-sm transition-all ${fullyOn ? 'start-0.5' : 'start-[22px]'}`} />
          </span>
        </button>
      )}
      <button
        type="button"
        onClick={() => void toggle()}
        disabled={busy}
        aria-pressed={fullyOn}
        aria-label={label}
        title={label}
        className={`${asSwitch ? 'hidden' : 'relative flex'} h-8 w-8 shrink-0 items-center justify-center rounded-full border transition sm:h-9 sm:w-9 ${
          fullyOn ? 'border-[#8ee035]/60 text-[#c8f08a]' : 'border-white/15 text-[#cfe3d3]'
        } ${className}`}
      >
        {busy || push === 'checking' ? (
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
        ) : sound ? (
          <Volume2 className="h-4 w-4" aria-hidden="true" />
        ) : (
          <VolumeX className="h-4 w-4" aria-hidden="true" />
        )}
        {!fullyOn && push !== 'checking' && (
          <span className="absolute -left-0.5 -top-0.5 h-2.5 w-2.5 rounded-full border-2 border-white bg-amber-400" aria-hidden="true" />
        )}
      </button>
      {note && (
        <div role="status" className="fixed inset-x-3 bottom-3 z-[70] mx-auto max-w-md rounded-2xl border border-white/15 bg-[#07170f] px-3.5 py-3 text-[12.5px] font-bold leading-6 text-[#eef6ea] shadow-2xl">
          <div className="flex items-start gap-2">
            <p className="flex-1">{note}</p>
            <button type="button" onClick={() => setNote(null)} className="shrink-0 rounded-lg px-2 py-0.5 text-[11px] font-bold text-[#9fb8a8]">تمام</button>
          </div>
        </div>
      )}
    </>
  )
}
