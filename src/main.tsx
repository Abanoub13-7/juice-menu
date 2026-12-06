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

// 2) Remove any service worker a previous deploy may have left in a browser,
//    and clear its caches, so nothing keeps working offline as an "app".
//    The order-alert worker is the one exception: it exists to show a notification,
//    has no fetch handler, and the site has no manifest, so it cannot make this
//    installable. Unregistering it on every load is why the alert switch read off
//    after a reload and why the phone kept getting a new push endpoint each visit.
const PUSH_WORKER_PATH = '/sw.js'
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.getRegistrations().then((registrations) => {
    registrations.forEach((registration) => {
      const workers = [registration.active, registration.installing, registration.waiting]
      if (workers.some((worker) => worker?.scriptURL.endsWith(PUSH_WORKER_PATH))) return
      registration.unregister()
    })
  })
}
if ('caches' in window) {
  caches.keys().then((names) => {
    names.forEach((name) => {
      caches.delete(name)
    })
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
