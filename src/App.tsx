import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import { CartProvider } from './context/CartContext'
import MenuPage from './pages/MenuPage'
import OrderPage from './pages/OrderPage'
import BaristaLoginPage from './pages/BaristaLoginPage'
import BaristaDashboardPage from './pages/BaristaDashboardPage'
import AdminPricePage from './pages/AdminPricePage'
import AdminMenuPage from './pages/AdminMenuPage'

export default function App() {
  return (
    <CartProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/" element={<MenuPage />} />
          <Route path="/order/:token" element={<OrderPage />} />
          <Route path="/barista/login" element={<BaristaLoginPage />} />
          <Route path="/barista" element={<BaristaDashboardPage />} />
          <Route path="/admin" element={<Navigate to="/admin/prices" replace />} />
          <Route path="/admin/prices" element={<AdminPricePage />} />
          <Route path="/admin/menu" element={<AdminMenuPage />} />
        </Routes>
      </BrowserRouter>
    </CartProvider>
  )
}
