import { BrowserRouter, Routes, Route } from 'react-router-dom'
import { ShopProvider } from './context/ShopContext'
import ShopLayout from './components/ShopLayout'
import LegacyRedirect from './components/LegacyRedirect'
import ShopRedirect from './components/ShopRedirect'
import LoadingScreen from './components/LoadingScreen'
import MenuPage from './pages/MenuPage'
import OrderPage from './pages/OrderPage'
import BaristaLoginPage from './pages/BaristaLoginPage'
import BaristaDashboardPage from './pages/BaristaDashboardPage'
import AdminMenuPage from './pages/AdminMenuPage'
import StaffPage from './pages/StaffPage'
import LoginPage from './pages/LoginPage'
import ShopsPage from './pages/ShopsPage'
import CreateShopPage from './pages/CreateShopPage'
import ChangePasswordPage from './pages/ChangePasswordPage'
import PlatformPage from './pages/PlatformPage'

export default function App() {
  return (
    <BrowserRouter>
      <ShopProvider>
        <Routes>
          {/* One shop per address: /s/<slug>/... */}
          <Route path="/s/:slug" element={<ShopLayout />}>
            <Route index element={<MenuPage />} />
            <Route path="order" element={<OrderPage />} />
            <Route path="order/:token" element={<OrderPage />} />
            <Route path="barista/login" element={<BaristaLoginPage />} />
            <Route path="barista" element={<BaristaDashboardPage />} />
            <Route path="admin" element={<ShopRedirect to="admin/menu" />} />
            <Route path="admin/prices" element={<ShopRedirect to="admin/menu" />} />
            <Route path="admin/menu" element={<AdminMenuPage />} />
            <Route path="admin/staff" element={<StaffPage />} />
            <Route path="*" element={<ShopRedirect />} />
          </Route>

          {/* Account pages: one login, then the shop (or the list of shops). */}
          <Route path="/login" element={<LoginPage />} />
          <Route path="/shops" element={<ShopsPage />} />
          <Route path="/shops/new" element={<CreateShopPage />} />
          <Route path="/account/password" element={<ChangePasswordPage />} />
          <Route path="/platform" element={<PlatformPage />} />

          {/* Old addresses: redirect to the same page of the original shop (alharam). */}
          <Route path="/" element={<LegacyRedirect />} />
          <Route path="/order" element={<LegacyRedirect to="order" />} />
          <Route path="/order/:token" element={<LegacyRedirect to="order" />} />
          <Route path="/barista/login" element={<LegacyRedirect to="barista/login" />} />
          <Route path="/barista" element={<LegacyRedirect to="barista" />} />
          <Route path="/admin" element={<LegacyRedirect to="admin/menu" />} />
          <Route path="/admin/prices" element={<LegacyRedirect to="admin/menu" />} />
          <Route path="/admin/menu" element={<LegacyRedirect to="admin/menu" />} />
          <Route path="*" element={<LegacyRedirect />} />
        </Routes>
        <LoadingScreen />
      </ShopProvider>
    </BrowserRouter>
  )
}
