import { ShoppingBag } from 'lucide-react'
import { useCart } from '../context/CartContext'
import { useLanguage } from '../lib/language'

interface CartButtonProps {
  onOpen: () => void
}

export default function CartButton({ onOpen }: CartButtonProps) {
  const { itemCount, subtotal } = useCart()
  const { t, money } = useLanguage()

  if (itemCount === 0) return null

  return (
    <button
      type="button"
      onClick={onOpen}
      aria-label={`${t('cart')}: ${itemCount} · ${money(subtotal)}`}
      className="fixed inset-x-4 bottom-[calc(1rem+env(safe-area-inset-bottom))] z-30 mx-auto flex max-w-2xl items-center justify-between rounded-[20px] bg-accent px-5 py-3.5 lg:max-w-md shadow-[0_12px_30px_rgba(113,62,19,0.2)] active:scale-[0.98] transition-transform"
    >
      <span className="flex items-center gap-2 font-bold text-on-accent">
        <ShoppingBag className="h-5 w-5" aria-hidden="true" />
        {t('cart')}
        <span className="flex h-5 min-w-[1.25rem] items-center justify-center rounded-full bg-on-accent px-1 text-[11px] font-extrabold text-accent-74">
          {itemCount}
        </span>
      </span>
      <span className="font-extrabold text-on-accent">{money(subtotal)}</span>
    </button>
  )
}
