import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App'
import LoadingScreen from './components/LoadingScreen'
import './index.css'
import { storeConfig } from './config/store'

// This menu is shown from the shop itself and must stay a plain website:
// never installable as a PWA or app.
// 1) Suppress any browser install prompt, even if a manifest is ever added.
window.addEventListener('beforeinstallprompt', (event) => {
  event.preventDefault()
})

// 2) Remove any service worker a previous deploy may have left in a browser,
//    and clear its caches, so nothing keeps working offline as an "app".
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.getRegistrations().then((registrations) => {
    registrations.forEach((registration) => {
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

document.title = `${storeConfig.nameAr} | ${storeConfig.nameEn} - المنيو`
const description = document.querySelector('meta[name="description"]')
description?.setAttribute('content', storeConfig.description)

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <>
      <App />
      <LoadingScreen />
    </>
  </React.StrictMode>,
)
