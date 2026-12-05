import { Outlet } from 'react-router-dom'
import { CartProvider } from '../context/CartContext'
import { useShopState } from '../context/ShopContext'
import { defaultShopPath } from '../lib/shopPath'
import { useLanguage } from '../lib/language'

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
  const { t } = useLanguage()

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
    return (
      <Centered>
        <p className="font-display text-xl font-bold">{t('shopLoadFailedTitle')}</p>
        <p className="mt-2 text-sm text-[#687268]">{t('shopLoadFailedBody')}</p>
        <button type="button" onClick={state.retry} className="mt-4 rounded-full bg-[#2f805e] px-4 py-2 text-sm font-bold text-white">{t('tryAgain')}</button>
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
