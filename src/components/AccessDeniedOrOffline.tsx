import { useEffect, useState } from 'react'
import { WifiOff } from 'lucide-react'
import { isSavedMember, lastShopAccess } from '../lib/staff'

/**
 * The one place the console decides between «the server said no» and «we could not ask».
 *
 * The role check is a round trip, and a phone in a dead spot, a timeout or a dropped wifi
 * all fail it. None of those is a permission answer: telling a signed-in owner he has no
 * rights because his signal died is the worst thing this console can say, because it is
 * both wrong and about him.
 *
 * So a screen asks here instead of writing the sentence itself. It shows the refusal only
 * when the server actually refused. Everything else is an offline state, in Arabic, with
 * one button, and the page corrects itself when the connection comes back.
 */

interface Props {
  /** The shop whose role check the page just made. */
  shopId: string
  /** Styling for the refusal sentence, so each screen keeps its own type and spacing. */
  className?: string
  /** Light pages (the shop list, the login side) use the paper palette. */
  tone?: 'console' | 'light'
}

function online(): boolean {
  try {
    return typeof navigator === 'undefined' || navigator.onLine !== false
  } catch {
    return true
  }
}

export default function AccessDeniedOrOffline({ shopId, className, tone = 'console' }: Props) {
  const access = lastShopAccess(shopId)
  const [back, setBack] = useState(online())

  // The network coming back is the moment this screen can answer for real, so it reloads
  // and asks again rather than waiting for the person to press something.
  useEffect(() => {
    if (access?.reachable) return
    const onOnline = () => {
      setBack(true)
      window.location.reload()
    }
    const onOffline = () => setBack(false)
    window.addEventListener('online', onOnline)
    window.addEventListener('offline', onOffline)
    return () => {
      window.removeEventListener('online', onOnline)
      window.removeEventListener('offline', onOffline)
    }
  }, [access?.reachable])

  // A shop this login was never given a role in gets the refusal, not the offline panel:
  // «مفيش نت» would tell him to fix his connection when the truth is that the shop is not
  // his. The offline panel is only for a login this phone knows is a member here, so the
  // member test comes first and on its own: an answer that never arrived, or no answer at
  // all, is not evidence of membership and may not be shown as one.
  const knownMember = isSavedMember(shopId)
  if (access?.reachable || !knownMember) {
    return <p className={className}>الشاشة دي لصاحب المحل أو المدير.</p>
  }

  const retry = () => {
    if (!online()) {
      setBack(false)
      return
    }
    window.location.reload()
  }

  if (tone === 'light') {
    return (
      <div role="status" className="rounded-2xl border border-c-line bg-c-card px-5 py-5 text-center">
        <WifiOff className="mx-auto h-7 w-7 text-c-faint" aria-hidden="true" />
        <p className="mt-3 text-[16px] font-bold text-c-ink">مفيش نت دلوقتي</p>
        <p className="mt-1 text-[14px] leading-6 text-c-muted">
          لسه مسجّل دخول زي ما إنت. مش قادرين نتأكد من صلاحيتك من غير شبكة، فمش هنقولك إنك مش مسموح.
        </p>
        <button
          type="button"
          onClick={retry}
          className="mt-4 inline-flex min-h-10 items-center rounded-full border border-c-line-strong px-5 text-[14px] font-bold text-c-ink"
        >
          جرّب تاني
        </button>
        {!back && <p className="mt-2 text-[12px] text-c-faint">هنحاول لوحدنا أول ما الشبكة ترجع.</p>}
      </div>
    )
  }

  return (
    <div role="status" className="mt-5 rounded-2xl border border-white/10 bg-white/[0.045] px-4 py-4">
      <div className="flex items-start gap-3">
        <WifiOff className="mt-0.5 h-5 w-5 shrink-0 text-[#9fb8a8]" aria-hidden="true" />
        <div className="min-w-0">
          <p className="text-sm font-bold text-white/85">مفيش نت دلوقتي</p>
          <p className="mt-1 text-[13px] leading-6 text-white/70">
            لسه مسجّل دخول زي ما إنت، وهنرجّع الصفحة دي لوحدنا أول ما الشبكة ترجع.
          </p>
          <button
            type="button"
            onClick={retry}
            className="pf-allow mt-3 inline-flex min-h-9 items-center rounded-full border border-white/25 px-4 text-[13px] font-extrabold text-white/90"
          >
            جرّب تاني
          </button>
        </div>
      </div>
    </div>
  )
}
