import { useEffect, useState } from 'react'
import { BellRing, BellOff } from 'lucide-react'
import { PANEL } from './console'
import { PUSH_MESSAGES_AR, onPushState, pushState, type PushState } from '../lib/push'

/**
 * What order notifications are doing on this phone, in full.
 *
 * The card has no button of its own: turning them on and approving the sound is the one
 * speaker button in the header, so there is a single place to tap and a single answer to
 * keep in sync. This card explains the state, because a permission the browser has
 * already blocked, or an iPhone that is not running the installed app, cannot be fixed
 * from a small icon.
 */
export default function PushSetupCard() {
  const [state, setState] = useState<PushState>('checking')

  // The bell in the header listens to the same answer, so enabling from either place
  // updates both without a reload.
  useEffect(() => {
    const off = onPushState(setState)
    void pushState().catch(() => undefined)
    return off
  }, [])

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
          <p className="mt-1 text-[11.5px] leading-6 text-white/50">
            التفعيل والقفل من زرار الصوت اللي فوق في الهيدر — هو اللي بيطلب إذن التنبيهات ويشغّل الصوت في نفس الدوسة.
          </p>
          <p className="mt-1.5 text-[11.5px] leading-6 text-white/40">
            صوت التنبيه والاهتزاز من إعدادات الموبايل نفسه مش من الموقع: أندرويد ← الإعدادات ← التطبيقات ← كروم ← الإشعارات ← الموقع ده، ومن هناك تغيّر الصوت والاهتزاز.
          </p>
        </div>
      </div>
    </section>
  )
}
