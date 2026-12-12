import { useEffect, useState } from 'react'
import { Download, Share, X } from 'lucide-react'

/**
 * «أضف للشاشة الرئيسية».
 *
 * Chrome and Android answer with a real install prompt, which the browser only offers
 * once the app is installable and only after the person has used it a little. iOS has no
 * such event: Safari installs from the share sheet, so an iPhone gets one line telling
 * them where to look instead of a button that cannot work.
 *
 * It stays out of the way otherwise: nothing is drawn until the browser offers the
 * install, and a person who dismisses it is not asked again on that phone.
 */

type PromptEvent = Event & { prompt: () => Promise<void>; userChoice?: Promise<{ outcome: string }> }

const DISMISSED_KEY = 'juice-menu.install-dismissed.v1'

function isStandalone(): boolean {
  try {
    return window.matchMedia('(display-mode: standalone)').matches
      || (window.navigator as Navigator & { standalone?: boolean }).standalone === true
  } catch {
    return false
  }
}

function isIosSafari(): boolean {
  const ua = navigator.userAgent
  const ios = /iPad|iPhone|iPod/.test(ua) || (navigator.maxTouchPoints > 1 && /Macintosh/.test(ua))
  const webkit = /WebKit/.test(ua) && !/CriOS|FxiOS|EdgiOS|OPiOS/.test(ua)
  return ios && webkit
}

function dismissed(): boolean {
  try {
    return window.localStorage.getItem(DISMISSED_KEY) === '1'
  } catch {
    return false
  }
}

export default function InstallApp({ variant = 'guest' }: { variant?: 'guest' | 'console' }) {
  const [offer, setOffer] = useState<PromptEvent | null>(null)
  const [installed, setInstalled] = useState(false)
  const [hidden, setHidden] = useState(true)
  const [iosHint, setIosHint] = useState(false)

  useEffect(() => {
    if (isStandalone() || dismissed()) return
    setHidden(false)
    // Safari never fires the event, so the iPhone gets the one line that helps.
    if (isIosSafari()) setIosHint(true)
    const onPrompt = (event: Event) => {
      event.preventDefault()
      setOffer(event as PromptEvent)
    }
    const onInstalled = () => { setInstalled(true); setHidden(true) }
    window.addEventListener('beforeinstallprompt', onPrompt)
    window.addEventListener('appinstalled', onInstalled)
    return () => {
      window.removeEventListener('beforeinstallprompt', onPrompt)
      window.removeEventListener('appinstalled', onInstalled)
    }
  }, [])

  function dismiss() {
    setHidden(true)
    try { window.localStorage.setItem(DISMISSED_KEY, '1') } catch { /* a browser that refuses storage still hides it for this visit */ }
  }

  async function install() {
    if (!offer) return
    try {
      await offer.prompt()
      const choice = await offer.userChoice
      if (choice?.outcome === 'accepted') setHidden(true)
      else dismiss()
    } catch {
      dismiss()
    } finally {
      setOffer(null)
    }
  }

  if (hidden || installed) return null
  if (!offer && !iosHint) return null

  const shell = variant === 'console'
    ? 'mt-2 flex flex-wrap items-center gap-2 rounded-xl border border-white/15 bg-white/[0.06] px-3 py-2 text-[12px] font-bold text-[#cfe3d3]'
    : 'mx-auto flex max-w-md flex-wrap items-center justify-center gap-2 rounded-2xl border border-line bg-white px-3 py-2 text-[12.5px] font-bold text-brand-strong'

  return (
    <div className={shell} role="note">
      {offer ? (
        <>
          <Download className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span className="min-w-0">{variant === 'console' ? 'ثبّت التطبيق على الشاشة الرئيسية' : 'ثبّت منيو المحل على الشاشة الرئيسية'}</span>
          <button type="button" onClick={() => void install()} className="rounded-full bg-[#2f805e] px-3 py-1 text-[12px] font-extrabold text-white active:scale-95">
            إضافة
          </button>
        </>
      ) : (
        <>
          <Share className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span className="min-w-0 text-start">
            على الآيفون: اضغط زرار المشاركة تحت، واختار «إضافة إلى الشاشة الرئيسية».
          </span>
        </>
      )}
      <button type="button" onClick={dismiss} aria-label="إخفاء" className="ms-auto rounded-full p-1 opacity-60 hover:opacity-100">
        <X className="h-3.5 w-3.5" aria-hidden="true" />
      </button>
    </div>
  )
}
