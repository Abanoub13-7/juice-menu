import { lazy, Suspense, useEffect, useState } from 'react'
import { BrowserRouter, Routes, Route } from 'react-router-dom'
import { ShopProvider } from './context/ShopContext'
import ShopLayout from './components/ShopLayout'
import LegacyRedirect from './components/LegacyRedirect'
import ShopRedirect from './components/ShopRedirect'
import LoadingScreen, { ShopMark } from './components/LoadingScreen'
import RouteGuard from './components/RouteBoundary'
import LiveAgainNotice from './components/LiveAgainNotice'
import ConsoleThemeSync from './components/ConsoleThemeSync'
import ConsoleLanguageLock from './components/ConsoleLanguageLock'
import StallWatchdog from './components/StallWatchdog'
import MenuPage from './pages/MenuPage'
// A walk-in customer only ever opens the menu, so the menu ships in the main bundle.
// The shop board, the platform dashboard and the account pages are fetched when their
// address is actually opened, which keeps the visitor's download to the menu alone.
const SuspendedReceiptsPage = lazy(() => import('./pages/SuspendedReceiptsPage'))
const OrderPage = lazy(() => import('./pages/OrderPage'))
const BaristaLoginPage = lazy(() => import('./pages/BaristaLoginPage'))
const BaristaDashboardPage = lazy(() => import('./pages/BaristaDashboardPage'))
const AdminMenuPage = lazy(() => import('./pages/AdminMenuPage'))
const StaffPage = lazy(() => import('./pages/StaffPage'))
const AdminTablesPage = lazy(() => import('./pages/AdminTablesPage'))
const AdminDeliveryPage = lazy(() => import('./pages/AdminDeliveryPage'))
const AdminDashboardPage = lazy(() => import('./pages/AdminDashboardPage'))
const OrdersPage = lazy(() => import('./pages/OrdersPage'))
const AdminNotificationsPage = lazy(() => import('./pages/AdminNotificationsPage'))
const StaffActivationPage = lazy(() => import('./pages/StaffActivationPage'))
const StaffInvitePage = lazy(() => import('./pages/StaffInvitePage'))
const LaunchPage = lazy(() => import('./pages/LaunchPage'))
const LoginPage = lazy(() => import('./pages/LoginPage'))
const ShopsPage = lazy(() => import('./pages/ShopsPage'))
const CreateShopPage = lazy(() => import('./pages/CreateShopPage'))
const ChangePasswordPage = lazy(() => import('./pages/ChangePasswordPage'))
const AccountSecurityPage = lazy(() => import('./pages/AccountSecurityPage'))
const PlatformPage = lazy(() => import('./pages/PlatformPage'))
const PlatformShopPage = lazy(() => import('./pages/PlatformShopPage'))
const PlatformBillingPage = lazy(() => import('./pages/PlatformBillingPage'))
const PlatformSubscriptionsPage = lazy(() => import('./pages/PlatformSubscriptionsPage'))
const PlatformShopsPage = lazy(() => import('./pages/PlatformShopsPage'))
const PlatformAccountPage = lazy(() => import('./pages/PlatformAccountPage'))
const ShopSubscriptionPage = lazy(() => import('./pages/ShopSubscriptionPage'))
const DriverPage = lazy(() => import('./pages/DriverPage'))
// The three public pages a shop owner (and a payment reviewer) opens once: kept out of
// the visitor's download like every other page that is not the menu.
const TermsPage = lazy(() => import('./pages/LegalPages').then((module) => ({ default: module.TermsPage })))
const PrivacyPage = lazy(() => import('./pages/LegalPages').then((module) => ({ default: module.PrivacyPage })))
const RefundsPage = lazy(() => import('./pages/LegalPages').then((module) => ({ default: module.RefundsPage })))

function PageFallback() {
  // The shop's own mark while a page's code arrives, on the splash's own background, so
  // the first load does not turn into a line of text on a blank page halfway through.
  //
  // A request that never settles is not a failure React can see: nothing throws, the
  // fallback simply stays. So the mark has a ceiling of its own, and after it the screen
  // says what is happening and gives the one action that helps - a reload onto the
  // current build. Without this, a phone whose chunk request hung sat on this screen for
  // ever with no way out and nothing to tap.
  const [late, setLate] = useState(false)
  useEffect(() => {
    const timer = window.setTimeout(() => setLate(true), 9000)
    return () => window.clearTimeout(timer)
  }, [])
  return (
    <div dir="rtl" className="brand-splash__fallback" role="status" aria-label="جارٍ تجهيز المنيو">
      <ShopMark />
      {late && (
        <div style={{ marginTop: 18, textAlign: 'center', fontFamily: 'system-ui, -apple-system, sans-serif' }}>
          <p style={{ fontSize: 13, fontWeight: 700, opacity: 0.75, margin: '0 0 10px' }}>
            الصفحة واخدة وقت أكتر من المعتاد.
          </p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            style={{ minHeight: 40, padding: '0 18px', borderRadius: 999, border: '1px solid currentColor', background: 'transparent', fontSize: 13, fontWeight: 800, cursor: 'pointer' }}
          >
            حدّث الصفحة
          </button>
        </div>
      )}
    </div>
  )
}


export default function App() {
  return (
    <BrowserRouter>
      {/* A screen whose own code did not arrive falls back to its saved copy instead of
          the crash screen; a real crash still reaches the guard in main.tsx. */}
      <RouteGuard>
      <ShopProvider>
        <ConsoleThemeSync />
        <ConsoleLanguageLock />
        <Suspense fallback={<PageFallback />}>
        <StallWatchdog />
        <Routes>
          {/* One shop per address: /s/<slug>/... */}
          <Route path="/s/:slug" element={<ShopLayout />}>
            <Route index element={<MenuPage />} />
            <Route path="order" element={<OrderPage />} />
            <Route path="order/:token" element={<OrderPage />} />
            <Route path="staff-invite" element={<StaffInvitePage />} />
            <Route path="barista/login" element={<BaristaLoginPage />} />
            <Route path="barista" element={<BaristaDashboardPage />} />
            <Route path="admin" element={<ShopRedirect to="admin/menu" />} />
            <Route path="admin/prices" element={<ShopRedirect to="admin/menu" />} />
            <Route path="admin/menu" element={<AdminMenuPage />} />
            <Route path="admin/staff" element={<StaffPage />} />
            <Route path="admin/tables" element={<AdminTablesPage />} />
            <Route path="admin/delivery" element={<AdminDeliveryPage />} />
            <Route path="admin/orders" element={<OrdersPage />} />
            <Route path="admin/dashboard" element={<ShopRedirect to="admin/overview" />} />
            <Route path="admin/suspended-receipts" element={<SuspendedReceiptsPage />} />
            <Route path="admin/subscription" element={<ShopSubscriptionPage />} />
            <Route path="admin/overview" element={<AdminDashboardPage />} />
            <Route path="admin/day" element={<OrdersPage initialTab="day" />} />
            <Route path="admin/all-orders" element={<OrdersPage initialTab="history" />} />
            <Route path="admin/notifications" element={<AdminNotificationsPage />} />
            <Route path="*" element={<ShopRedirect />} />
          </Route>

          {/* Account pages: one login, then the shop (or the list of shops). */}
          {/* The driver's page: one order, no login, nothing else. */}
          <Route path="/d/:token" element={<DriverPage />} />
          <Route path="/staff-activation" element={<StaffActivationPage />} />
          <Route path="/login" element={<LoginPage />} />
          <Route path="/shops" element={<ShopsPage />} />
          <Route path="/shops/new" element={<CreateShopPage />} />
          <Route path="/account/password" element={<ChangePasswordPage />} />
          <Route path="/account/security" element={<AccountSecurityPage />} />
          <Route path="/platform" element={<PlatformPage />} />
          <Route path="/platform/shop/:shopId" element={<PlatformShopPage />} />
          <Route path="/platform/billing" element={<PlatformBillingPage />} />
          <Route path="/platform/subscriptions" element={<PlatformSubscriptionsPage />} />
          <Route path="/platform/shops" element={<PlatformShopsPage />} />
          <Route path="/platform/account" element={<PlatformAccountPage />} />

          {/* Public pages: no login, and nothing from the database is needed to read them. */}
          <Route path="/terms" element={<TermsPage />} />
          <Route path="/privacy" element={<PrivacyPage />} />
          <Route path="/refunds" element={<RefundsPage />} />

          {/* Old addresses: redirect to the same page of the original shop (alharam). */}
          {/* The installed app opens here and lands by who is signed in; a plain visit
              to the root still opens the first shop's menu. */}
          <Route path="/" element={<LaunchPage />} />
          <Route path="/order" element={<LegacyRedirect to="order" />} />
          <Route path="/order/:token" element={<LegacyRedirect to="order" />} />
          <Route path="/barista/login" element={<LegacyRedirect to="barista/login" />} />
          <Route path="/barista" element={<LegacyRedirect to="barista" />} />
          <Route path="/admin" element={<LegacyRedirect to="admin/menu" />} />
          <Route path="/admin/prices" element={<LegacyRedirect to="admin/menu" />} />
          <Route path="/admin/menu" element={<LegacyRedirect to="admin/menu" />} />
          <Route path="*" element={<LegacyRedirect />} />
        </Routes>
        </Suspense>
        <LiveAgainNotice />
        <LoadingScreen />
      </ShopProvider>
      </RouteGuard>
    </BrowserRouter>
  )
}
