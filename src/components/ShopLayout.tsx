import { Outlet } from 'react-router-dom'
import { CartProvider } from '../context/CartContext'
import { useShopState } from '../context/ShopContext'
import { defaultShopPath } from '../lib/shopPath'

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

  if (state.status === 'loading') return <Centered><p className="text-sm text-[#687268]">جارٍ التحميل...</p></Centered>

  if (state.status === 'missing') {
    return (
      <Centered>
        <p className="font-display text-xl font-bold">المحل ده مش موجود</p>
        <p className="mt-2 text-sm text-[#687268]">راجع الرابط أو امسح الـ QR تاني.</p>
        <a href={defaultShopPath()} className="mt-4 rounded-full bg-[#2f805e] px-4 py-2 text-sm font-bold text-white">فتح المنيو</a>
      </Centered>
    )
  }

  if (state.status === 'error') {
    return (
      <Centered>
        <p className="font-display text-xl font-bold">تعذر تحميل بيانات المحل</p>
        <p className="mt-2 text-sm text-[#687268]">اتأكد من الاتصال بالإنترنت وحاول تاني.</p>
        <button type="button" onClick={state.retry} className="mt-4 rounded-full bg-[#2f805e] px-4 py-2 text-sm font-bold text-white">المحاولة مرة أخرى</button>
      </Centered>
    )
  }

  // key: switching shops remounts the cart, so a cart never crosses shops.
  return (
    <CartProvider key={state.shop.id}>
      <Outlet />
    </CartProvider>
  )
}
