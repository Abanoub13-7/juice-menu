import { useEffect, useState } from 'react'

/**
 * The app's own last line of defence against a splash that never ends.
 *
 * Every read the app makes before it can draw - the session, the shop, the serving answer,
 * the role - has a deadline of its own now. This is the backstop for what those deadlines
 * still miss: a phone that was asleep with a request in flight, a resume that leaves a
 * promise pending for ever, a screen that is simply still waiting.
 *
 * boot.js in index.html can only recover a page whose root is empty. Once the app has drawn
 * its own loading screen the root has children, so boot.js stands down - and the person is
 * left looking at a logo on cream with nothing to tap. So the app says what it is doing, on
 * the root element, and this watches that:
 *
 *   data-app="loading"  a screen is up and waiting on something
 *   data-app="ready"    the real screen is drawn
 *   data-app="stalled"  this watchdog has taken over
 *
 * Past the deadline the logo is replaced by the truth and one button, in Arabic.
 */
/** The words the app uses while it is still waiting on something. A screen that says one
 *  of these and nothing else has told the person nothing they can act on. */
const WAITING_WORDS = ['جارٍ التحميل', 'جارِ التحميل', 'جارِ التحقق', 'جارِ تحميل', 'بنجهّز', 'بنحضّر', 'جارٍ تجهيز']

/**
 * Four and a half seconds.
 *
 * A screen that is waiting says so, and a person standing in a shop does not wait fifteen
 * seconds to find out. This used to be twelve, which with the tick and the time before the
 * app drew meant fourteen to fifteen seconds of nothing. The panel is not a verdict the
 * person is stuck with: the screen keeps loading underneath and takes the panel back the
 * moment it draws, so a phone on a slow connection sees "still working" and then its
 * screen, and a phone that is really stuck gets the retry while it is still looking.
 */
const LIMIT_MS = 4500

export default function StallWatchdog() {
  const [stalled, setStalled] = useState(false)

  useEffect(() => {
    const started = Date.now()
    const timer = window.setInterval(() => {
      const root = document.documentElement
      const state = root.dataset.app
      // The shop gate says what it is doing on the root; a page waiting on its own data says
      // it in words. Both are the same thing to the person: nothing to tap.
      const text = document.body ? (document.body.innerText || '').trim() : ''
      const waiting = WAITING_WORDS.some((word) => text.includes(word))
      // A page showing the shop plus one line saying it is checking is not a stuck page:
      // there is something to read and something to tap. Only a screen with nothing but a
      // waiting line is the failure this exists for.
      const thin = text.length < 220
      const stuck = (state === 'loading' || (waiting && thin)) && Date.now() - started > LIMIT_MS
      if (stuck) {
        root.dataset.app = 'stalled'
        setStalled(true)
      } else {
        // The page finished while this was up: hand the screen back to it.
        setStalled((was) => (was ? false : was))
      }
    }, 1000)
    // The connection coming back is the moment this screen can finish: it tries again on
    // its own rather than waiting for the person to notice a button.
    const onOnline = () => window.location.reload()
    window.addEventListener('online', onOnline)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener('online', onOnline)
    }
  }, [])

  if (!stalled) return null

  return (
    <div
      dir="rtl"
      role="alert"
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 2147483000,
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 10,
        background: '#f6f3e9',
        color: '#0a3d33',
        fontFamily: 'system-ui, -apple-system, sans-serif',
        padding: 24,
        textAlign: 'center',
      }}
    >
      <img src="/platform-logo.webp" alt="" style={{ width: 64, height: 64, objectFit: 'contain' }} />
      <p style={{ fontSize: 17, fontWeight: 800, margin: '10px 0 0' }}>الصفحة بتاخد وقت أطول من المعتاد</p>
      <p style={{ fontSize: 13, margin: 0, opacity: 0.75, maxWidth: 280, lineHeight: 1.8 }}>
        لسه بنحاول نفتحها. جرّب تاني، ولو وقفت كده تاني اقفل التطبيق وافتحه من جديد.
      </p>
      <button
        type="button"
        onClick={() => window.location.reload()}
        style={{ marginTop: 12, padding: '11px 22px', borderRadius: 999, background: '#0a3d33', color: '#f6f3e9', fontWeight: 800, fontSize: 14, border: 0 }}
      >
        جرّب تاني
      </button>
    </div>
  )
}
