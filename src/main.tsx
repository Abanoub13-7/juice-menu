import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App'
import { LanguageProvider } from './lib/language'
import './index.css'
import './console-theme.css'

// This menu is shown from the shop itself and must stay a plain website:
// never installable as a PWA or app.
// 1) Suppress any browser install prompt, even if a manifest is ever added.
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
//    and never becomes an installed app.
// 3) A deploy replaces the files a lazily loaded page asks for, and an import that
//    fails leaves the page blank with nothing to click. One reload fetches the
//    current build; the flag stops a loop when the failure is something else.
window.addEventListener('vite:preloadError', () => {
  try {
    if (sessionStorage.getItem('jm-chunk-reload') === '1') return
    sessionStorage.setItem('jm-chunk-reload', '1')
  } catch {
    /* storage is optional */
  }
  window.location.reload()
})
window.setTimeout(() => {
  try { sessionStorage.removeItem('jm-chunk-reload') } catch { /* storage is optional */ }
}, 15000)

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

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <LanguageProvider>
      <App />
    </LanguageProvider>
  </React.StrictMode>,
)
