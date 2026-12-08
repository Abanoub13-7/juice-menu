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
  onToken,
}: {
  siteKey: string
  nonce?: number
  onToken: (token: string | null) => void
}) {
  const box = useRef<HTMLDivElement | null>(null)
  const [failed, setFailed] = useState(false)
  const token = useRef(onToken)
  token.current = onToken

  useEffect(() => {
    if (!siteKey) return
    let widgetId: string | null = null
    let gone = false
    setFailed(false)
    token.current(null)

    loadScript()
      .then(() => {
        const ts = (window as TurnstileWindow).turnstile
        if (!ts || !box.current || gone) return
        box.current.innerHTML = ''
        widgetId = ts.render(box.current, {
          sitekey: siteKey,
          language: 'ar',
          theme: 'light',
          callback: (value: string) => token.current(value),
          'expired-callback': () => token.current(null),
          'error-callback': () => {
            token.current(null)
            return true
          },
        })
      })
      .catch(() => {
        if (!gone) setFailed(true)
      })

    return () => {
      gone = true
      const ts = (window as TurnstileWindow).turnstile
      if (ts && widgetId) {
        try {
          ts.remove(widgetId)
        } catch {
          // the widget is already gone with the drawer
        }
      }
    }
  }, [siteKey, nonce])

  if (!siteKey) return null

  return (
    <div className="mt-3">
      <div ref={box} className="min-h-[65px]" />
      {failed && (
        <p className="mt-1 text-[11.5px] leading-5 text-[#9b2c2c]">
          التحقق مش راضي يحمّل. حدّث الصفحة، ولو فضل كده كلّم المحل واطلب على التليفون.
        </p>
      )}
    </div>
  )
}
