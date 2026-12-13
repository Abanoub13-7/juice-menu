import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App'
import { supabase } from './lib/supabase'
import { hardReset } from './lib/hardReset'
import { LanguageProvider } from './lib/language'
import './index.css'
import './console-theme.css'

// Customers install this from the shop's own page and open it from the home screen, so
// it is a web app that has to behave when launched that way. It still never nags: no
// install banner, no badge, nothing that interrupts a person reading a menu.
// 1) Suppress the browser's own install prompt: installing is offered in the page, not
//    pushed at the visitor.
window.addEventListener('beforeinstallprompt', (event) => {
  event.preventDefault()
})

// 2) The worker at /sw.js stays: it shows the order notification, and it keeps the
//    console's shell so the board opens when the phone has no connection. Any other
//    worker a previous deploy left behind is removed.
//    It is registered on every load, not only when someone turns alerts on, because
//    the board has to open offline for staff who never touched the alert switch.
//    updateViaCache: 'none' fetches the worker itself from the network instead of the
//    browser's HTTP cache, and update() asks for the newest one now rather than on
//    the browser's own schedule. There is still no manifest, so this stays a website
//    and it is launched as a web app only through the manifest.
// 3) A deploy replaces the files a lazily loaded page asks for, and an import that
//    fails leaves the page blank with nothing to click. One reload fetches the
//    current build; the flag stops a loop when the failure is something else.
//    A phone with no connection is the other case: reloading there asks for the same
//    missing file and lands on the crash screen, so the screen itself falls back to the
//    copy it saved instead (see components/RouteBoundary.tsx).
window.addEventListener('vite:preloadError', () => {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return
  try {
    if (sessionStorage.getItem('jm-chunk-reload') === '1') {
      // The reload did not fix it, so the page in front of the person is a shell whose
      // files are not coming: clear the worker and its caches and load from the server,
      // which is the part he would otherwise do by hand in the browser settings.
      void hardReset().then(() => window.location.reload())
      return
    }
    sessionStorage.setItem('jm-chunk-reload', '1')
  } catch {
    /* storage is optional */
  }
  window.location.reload()
})
window.setTimeout(() => {
  try { sessionStorage.removeItem('jm-chunk-reload') } catch { /* storage is optional */ }
}, 15000)

// A phone that slept past the token's hour comes back with an expired token. Asking for
// the session on the way back in refreshes it there and then, instead of on whichever
// request happens to be first and fails.
const authClient = supabase
if (authClient) {
  const refreshOnReturn = () => {
    if (document.visibilityState === 'visible') void authClient.auth.getSession().catch(() => undefined)
  }
  document.addEventListener('visibilitychange', refreshOnReturn)
  window.addEventListener('focus', refreshOnReturn)
}

// A refresh the server refused is a signed-out device, not a dead page. The same sign-in
// a person reaches after signing out is where this goes, and it is reached once: the
// screens themselves send a null session there too.
window.addEventListener('jm-session-expired', () => {
  const path = window.location.pathname
  if (/^\/(login|shops|create-shop)(\/|$)/.test(path)) return
  window.location.replace('/login')
})

const PUSH_WORKER_PATH = '/sw.js'
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.getRegistrations().then((registrations) => {
    registrations.forEach((registration) => {
      const workers = [registration.active, registration.installing, registration.waiting]
      if (workers.some((worker) => worker?.scriptURL.endsWith(PUSH_WORKER_PATH))) return
      registration.unregister()
    })
  })
  navigator.serviceWorker
    .register(PUSH_WORKER_PATH, { scope: '/', updateViaCache: 'none' })
    .then((registration) => {
      void registration.update()
    })
    .catch(() => {
      /* a browser that refuses the worker still runs the site, just not offline */
    })
}

// The page title and meta tags are set per shop by ShopProvider once the shop is loaded.

/**
 * A page that crashes should say so, not go blank.
 *
 * A cream rectangle tells the person nothing: no cause, no button, no way back. This
 * catches a render that threw and offers the one action that helps, which is a reload
 * onto the current build.
 */
class CrashGuard extends React.Component<{ children: React.ReactNode }, { failed: boolean }> {
  state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  componentDidCatch(error: unknown) {
    // One line in the console, for whoever is looking. The page itself stays calm.
    console.error('page crashed', error)
  }

  render() {
    if (!this.state.failed) return this.props.children
    return (
      <div dir="rtl" style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#f6f3e9', color: '#0a3d33', fontFamily: 'system-ui, -apple-system, sans-serif', padding: 24 }}>
        <div style={{ textAlign: 'center', maxWidth: 320 }}>
          <p style={{ fontWeight: 800, fontSize: 17, margin: '0 0 8px' }}>حصلت مشكلة في الصفحة</p>
          <p style={{ fontSize: 13, margin: '0 0 16px', opacity: 0.75 }}>اضغط تحديث وهترجع زي ما كانت.</p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            style={{ padding: '10px 18px', borderRadius: 12, background: '#0a3d33', color: '#f6f3e9', fontWeight: 800, fontSize: 14, border: 0 }}
          >
            تحديث
          </button>
        </div>
      </div>
    )
  }
}

// The document draws the logo and «جارٍ التحميل…» before any of this runs, so the first
// frame is the app's own and not an empty cream rectangle. It goes the moment the app
// takes the page over.
document.getElementById('jm-boot-splash')?.remove()

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <CrashGuard>
      <LanguageProvider>
        <App />
      </LanguageProvider>
    </CrashGuard>
  </React.StrictMode>,
)
