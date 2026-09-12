import { BrowserRouter, Routes, Route } from 'react-router-dom'
import { CartProvider } from './context/CartContext'
import MenuPage from './pages/MenuPage'
import OrderPage from './pages/OrderPage'
import BaristaLoginPage from './pages/BaristaLoginPage'
import BaristaDashboardPage from './pages/BaristaDashboardPage'

export default function App() {
  return (
    <CartProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/" element={<MenuPage />} />
          <Route path="/order/:token" element={<OrderPage />} />
          <Route path="/barista/login" element={<BaristaLoginPage />} />
          <Route path="/barista" element={<BaristaDashboardPage />} />
        </Routes>
      </BrowserRouter>
    </CartProvider>
  )
}
