import { useEffect, useRef, useState } from 'react'

/**
 * The quick "you are not a robot" check on the delivery form.
 *
 * Rendered only when the platform has both captcha keys set, because the site key
 * arrives with the shop's delivery settings and is empty otherwise. Cloudflare's
 * script is fetched the moment the form needs it, never on the menu's first paint,
 * and a token is spent by one order: the parent bumps `nonce` after a refusal so
 * the guest gets a fresh one instead of a dead form.
 */

const SCRIPT = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'

let loader: Promise<void> | null = null

function loadScript(): Promise<void> {
  if (loader) return loader
  loader = new Promise<void>((resolve, reject) => {
    if (typeof document === 'undefined') {
      reject(new Error('no-window'))
      return
    }
    const existing = document.querySelector<HTMLScriptElement>('script[data-turnstile]')
    if (existing) {
      if (existing.dataset.loaded === 'true') resolve()
      else {
        existing.addEventListener('load', () => resolve())
        existing.addEventListener('error', () => reject(new Error('script')))
      }
      return
    }
    const script = document.createElement('script')
    script.src = SCRIPT
    script.async = true
    script.defer = true
    script.dataset.turnstile = 'true'
    script.onload = () => {
      script.dataset.loaded = 'true'
      resolve()
    }
    script.onerror = () => reject(new Error('script'))
    document.head.appendChild(script)
  })
  return loader
}

interface TurnstileWindow extends Window {
  turnstile?: {
    render: (el: HTMLElement, options: Record<string, unknown>) => string
    remove: (id: string) => void
  }
}

export default function TurnstileWidget({
  siteKey,
  nonce = 0,
  size,
  variant = 'guest',
  onToken,
}: {
  siteKey: string
  nonce?: number
  /** 'console' is a shop owner or staff signing in: the fallback never sends them to the phone. */
  variant?: 'guest' | 'console'
  /**
   * Cloudflare's own sizes: 'normal' is the thin bar (300x65), 'compact' is the small
   * square, 'flexible' fills the width and can grow into a tall card. The guest checkout
   * wants the bar: a square there covers the total and the send button on a phone.
   */
  size?: 'normal' | 'compact' | 'flexible'
  onToken: (token: string | null) => void
}) {
  const box = useRef<HTMLDivElement | null>(null)
  const [failed, setFailed] = useState(false)
  // Cloudflare's box can open in its own failure state and never answer: no token, no
  // error of ours, and a guest left with a disabled button and nothing to press. A
  // second clock, and a button that draws the box again, are the difference between a
  // lost order and one more try.
  const [stuck, setStuck] = useState(false)
  // false until Cloudflare answers, so the guest is told what the dead button is waiting for
  const [ready, setReady] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const token = useRef(onToken)
  token.current = onToken

  useEffect(() => {
    if (!siteKey) return
    let widgetId: string | null = null
    let gone = false
    let answered = false
    setFailed(false)
    setStuck(false)
    setReady(false)
    token.current(null)
    const patience = window.setTimeout(() => { if (!gone && !answered) setStuck(true) }, 6000)

    loadScript()
      .then(() => {
        const ts = (window as TurnstileWindow).turnstile
        if (!ts || !box.current || gone) return
        box.current.innerHTML = ''
        widgetId = ts.render(box.current, {
          sitekey: siteKey,
          language: 'ar',
          ...(size ? { size } : {}),
          theme: 'light',
          callback: (value: string) => { answered = true; setStuck(false); setReady(true); token.current(value) },
          'expired-callback': () => { setReady(false); token.current(null) },
          'error-callback': () => {
            answered = true
            token.current(null)
            setStuck(true)
            // true stops Cloudflare from drawing its own error card over the box: the
            // guest gets one sentence and one button instead of a dead widget.
            return true
          },
        })
      })
      .catch(() => {
        if (!gone) setFailed(true)
      })

    return () => {
      gone = true
      window.clearTimeout(patience)
      const ts = (window as TurnstileWindow).turnstile
      if (ts && widgetId) {
        try {
          ts.remove(widgetId)
        } catch {
          // the widget is already gone with the drawer
        }
      }
    }
  }, [siteKey, nonce, attempt, size])

  if (!siteKey) return null

  return (
    <div className="mt-2">
      {/* Centred and no wider than the sheet: the bar sits in the flow of the footer,
          above the total and the button, and never over them. */}
      {/* Cloudflare's flexible frame fills the width it is given and wraps its own label
          into a taller card. Pinned to the thin bar's 300px, the label was cropped at the
          bottom edge of the frame; it gets the sheet's width and the card's height. */}
      <div
        ref={box}
        className={
          size === 'flexible'
            ? 'mx-auto flex min-h-[78px] w-full items-center justify-center'
            : 'mx-auto flex min-h-[65px] w-full max-w-[300px] items-center justify-center'
        }
      />
      {!ready && !failed && !stuck && (
        <p className="mt-1 text-[11px] leading-5 text-muted-50">
          مستنيين التحقق الأمني يخلص، وبعدها زرار الإرسال يفتح.
        </p>
      )}
      {(failed || stuck) && (
        <div className="mt-1 rounded-lg bg-[#9b2c2c]/8 px-2.5 py-2">
          <p className="text-[11.5px] leading-5 text-[#9b2c2c]">
            {variant === 'console'
              ? 'التحقق مش راضي يظهر. دوس الزرار ده، ولو فضل كده جرّب تحديث الصفحة أو شبكة تانية. الدخول من غير التحقق مش متاح.'
              : 'التحقق مش راضي يظهر. دوس الزرار ده، ولو فضل كده كلّم المحل واطلب على التليفون.'}
          </p>
          <button
            type="button"
            onClick={() => { setFailed(false); setStuck(false); setAttempt((value) => value + 1) }}
            className="mt-1.5 h-8 rounded-lg bg-[#9b2c2c] px-3 text-[12px] font-extrabold text-white active:scale-95"
          >
            جرّب التحقق تاني
          </button>
        </div>
      )}
    </div>
  )
}
