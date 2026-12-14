import { useEffect } from 'react'
import { Link, Outlet, useLocation } from 'react-router-dom'
import { CartProvider } from '../context/CartContext'
import { useShopState, useShopSubscription, useSubscriptionReady } from '../context/ShopContext'
import { defaultShopPath } from '../lib/shopPath'
import { useLanguage } from '../lib/language'
import { drawnImageUrls, ensureShellWorker, precacheShopImages, useOnline } from '../lib/offline'
import OfflineNotice from './OfflineNotice'
import { isConsolePath } from '../lib/consoleTheme'

function Centered({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-[#fbfaf6] px-6 text-center text-[#20352a]">
      {children}
    </div>
  )
}

/** Gate for every /s/<slug>/... page: nothing renders until the shop is known, and the cart is per shop. */
export default function ShopLayout() {
  const state = useShopState()
  const shopSlug = (state as { shop?: { id?: string } }).shop?.id ?? ''
  const { t } = useLanguage()
  const online = useOnline()
  const { pathname } = useLocation()
  // The menu page itself, with no page after the shop: it carries its own saved-copy card.
  const isMenuRoute = /^\/s\/[^/]+\/?$/.test(pathname)
  // The console says the same thing in its own banner, in the console's own words: the
  // guest pill on top of it said the menu still takes orders, which is not the console's
  // story, and two notices about one connection is noise.
  const isConsoleRoute = isConsolePath(pathname)

  // Keep the app's own files on the phone from the first visit, so the menu opens in a
  // dead spot instead of the browser's error page. This used to be installed only by the
  // console's alert button, which a guest never presses.
  useEffect(() => { ensureShellWorker() }, [])

  // What the app is doing, for the stall watchdog and for boot.js: a loading screen that
  // never ends looks exactly like a working one, so the app has to say which it is.
  useEffect(() => {
    document.documentElement.dataset.app = state.status === 'loading' ? 'loading' : 'ready'
  }, [state.status])

  // This shop's own manifest, so an install from this menu opens this menu and carries
  // the shop's name and colour on the home screen. The platform's manifest comes back
  // when the page leaves the shop.
  useEffect(() => {
    // Nothing to point at until the shop is known. Without this the effect ran on the first
    // render with an empty slug, and every page load asked for /api/manifest?shop= , which
    // the function answers with 400.
    if (!shopSlug) return
    const link = document.querySelector<HTMLLinkElement>('link[rel="manifest"]')
    if (!link) return
    const original = link.getAttribute('href') ?? '/manifest.webmanifest'
    link.setAttribute('href', `/api/manifest?shop=${encodeURIComponent(shopSlug)}`)
    return () => { link.setAttribute('href', original) }
  }, [shopSlug])

  // Once the page has painted, the pictures it drew are the ones worth keeping: the shop's
  // logo, its cover and the photos on the cards. A second pass a few seconds later catches
  // the ones that arrive with the menu rather than the shop.
  useEffect(() => {
    const timers = [1500, 5000].map((ms) => window.setTimeout(() => precacheShopImages(drawnImageUrls()), ms))
    return () => timers.forEach((timer) => window.clearTimeout(timer))
  }, [state.status])

  if (state.status === 'loading') return <Centered><p className="text-sm text-[#687268]">{t('loadingShort')}</p></Centered>

  if (state.status === 'missing') {
    return (
      <Centered>
        <p className="font-display text-xl font-bold">{t('shopMissingTitle')}</p>
        <p className="mt-2 text-sm text-[#687268]">{t('shopMissingBody')}</p>
        <a href={defaultShopPath()} className="mt-4 rounded-full bg-[#2f805e] px-4 py-2 text-sm font-bold text-white">{t('openMenu')}</a>
      </Centered>
    )
  }

  if (state.status === 'error') {
    // With no connection this is not a broken shop: it is a phone that has never opened
    // this menu before, so there is no copy to show. Say that instead of «failed».
    if (!online) {
      return (
        <Centered>
          <p className="font-display text-xl font-bold">{t('offlineNoCopyTitle')}</p>
          <p className="mt-2 text-sm text-[#687268]">{t('offlineNoCopyBody')}</p>
          <button type="button" onClick={state.retry} className="mt-4 rounded-full bg-[#2f805e] px-4 py-2 text-sm font-bold text-white">{t('tryAgain')}</button>
        </Centered>
      )
    }
    return (
      <Centered>
        <p className="font-display text-xl font-bold">{t('shopLoadFailedTitle')}</p>
        <p className="mt-2 text-sm text-[#687268]">{t('shopLoadFailedBody')}</p>
        <button type="button" onClick={state.retry} className="mt-4 rounded-full bg-[#2f805e] px-4 py-2 text-sm font-bold text-white">{t('tryAgain')}</button>
      </Centered>
    )
  }

  return (
    <CartProvider key={state.shop.id}>
      <OfflineNotice showOffline={!isMenuRoute && !isConsoleRoute} />
      <ConsoleGate slug={state.shop.id} />
    </CartProvider>
  )
}

/**
 * A shop without a plan has no console: the owner gets the renewal page and the way back
 * in, and nothing else inside the console opens until a plan is recorded. The answer comes
 * from the same `serving` flag the customer page reads, so there is one place that decides.
 */
function ConsoleGate({ slug }: { slug: string }) {
  const location = useLocation()
  const subscription = useShopSubscription()
  const ready = useSubscriptionReady()
  const { t } = useLanguage()
  const console_ = /\/(admin|barista)(\/|$)/.test(location.pathname)
  const open = /\/barista\/login$/.test(location.pathname) || /\/admin\/subscription$/.test(location.pathname)
  // A console page waits for the answer instead of opening on a guess: with the answer still
  // in flight the page used to mount, call the database and send the owner to the login screen
  // instead of showing him the renewal notice.
  if (console_ && !open && !ready) {
    return <Centered><p className="text-sm text-[#687268]">{t('loadingShort')}</p></Centered>
  }
  const receiptRoute = location.pathname.replace(/\/$/, '') === `/s/${slug}/admin/suspended-receipts`
  const suspendedReceipts = receiptRoute && subscription?.serving_state === 'suspended'
  if (receiptRoute && !suspendedReceipts) return <Centered><p className="text-sm">الصفحة دي مخصصة لإيصالات المحل الموقوف.</p></Centered>
  const locked = console_ && !open && subscription?.serving === false
  if (!locked || suspendedReceipts) return <Outlet />
  // The renewal route belongs to the owner. A barista on a locked shop is told to go to them
  // instead of being sent to a page that will refuse the account.
  const barista = /\/barista(\/|$)/.test(location.pathname)
  const renew = `/s/${slug}/admin/subscription`
  return (
    <Centered>
      <p className="font-display text-xl font-bold">المحل مش شغال من غير باقة</p>
      <p className="mt-2 max-w-sm text-sm leading-relaxed text-[#687268]">
        {barista
          ? 'اشتراك المحل مش مفعّل، فلوحة الباريستا مقفولة. كلّم صاحب المحل يجدد الباقة.'
          : 'اشتراك المحل مش مفعّل، فكل حاجة في لوحة التحكم مقفولة. اختار باقة أو جدّد الباقة، وأول ما تتسجل الباقة هتفتح تاني.'}
      </p>
      {!barista && subscription?.serving_state === 'suspended' && (
        <Link to={`/s/${slug}/admin/suspended-receipts`} className="mt-3 text-sm font-bold underline">إيصالات التحويل لصاحب المحل</Link>
      )}
      {barista ? null : (
        <Link to={renew} className="mt-4 rounded-full bg-[#2f805e] px-4 py-2 text-sm font-bold text-white">
          جدّد الباقة
        </Link>
      )}
    </Centered>
  )
}
