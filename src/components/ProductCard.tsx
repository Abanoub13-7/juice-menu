import { useState } from 'react'
import { Minus, Plus, ShoppingBag } from 'lucide-react'
import type { Product } from '../types/menu'
import { useCart } from '../context/CartContext'
import SizeSelector from './SizeSelector'
import CategoryTile from './CategoryTile'
import { MAX_QUANTITY } from '../context/CartContext'

interface ProductCardProps {
  product: Product
  /** category or subcategory id, used only to pick a decorative icon/gradient */
  visualKey?: string
}

export default function ProductCard({ product, visualKey }: ProductCardProps) {
  const { addLine } = useCart()
  const [selectedSize, setSelectedSize] = useState(product.sizes[0]?.label ?? '')
  const [quantity, setQuantity] = useState(1)
  const [justAdded, setJustAdded] = useState(false)

  const activeSize = product.sizes.find((s) => s.label === selectedSize) ?? product.sizes[0]

  function handleAdd() {
    if (!activeSize) return
    addLine({
      productId: product.id,
      productName: product.name,
      sizeLabel: activeSize.label,
      unitPrice: activeSize.price,
      quantity,
    })
    setQuantity(1)
    setJustAdded(true)
    window.setTimeout(() => setJustAdded(false), 1400)
  }

  return (
    <article className="group flex min-w-0 flex-col overflow-hidden rounded-[22px] border border-[#e8e0d2] bg-white shadow-[0_10px_30px_rgba(56,44,24,0.06)] transition duration-300 hover:-translate-y-0.5 hover:shadow-[0_16px_34px_rgba(56,44,24,0.11)]">
      <CategoryTile visualKey={visualKey} product={product} />
      <div className="flex flex-1 flex-col gap-3 p-3.5">
        <div className="min-w-0">
          <h3 className="font-bold text-[16px] leading-snug text-[#20352a]">{product.name}</h3>
            {product.ingredients && (
              <p className="mt-1 line-clamp-2 text-[12px] leading-snug text-[#7c847b]">{product.ingredients}</p>
            )}
            {product.needsReview && (
              <p className="mt-1 inline-flex items-center gap-1 rounded bg-[#fff0e7] px-1.5 py-0.5 text-[10.5px] font-semibold text-[#c5683e]">
                السعر قيد المراجعة اليدوية
              </p>
            )}
        </div>

      <div className="mt-auto flex flex-col gap-3">
        <SizeSelector sizes={product.sizes} selectedLabel={activeSize?.label ?? ''} onSelect={setSelectedSize} />

        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center rounded-full border border-[#e6dfd3] bg-[#faf8f3]">
            <button
              type="button"
              onClick={() => setQuantity((q) => Math.max(1, q - 1))}
              aria-label="إنقاص الكمية"
              className="flex h-9 w-9 items-center justify-center text-[#5f6c61] active:scale-90"
            >
              <Minus className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
            <span className="w-5 text-center text-sm font-bold text-[#20352a]" aria-live="polite">
              {quantity}
            </span>
            <button
              type="button"
              onClick={() => setQuantity((q) => Math.min(MAX_QUANTITY, q + 1))}
              aria-label="زيادة الكمية"
              className="flex h-9 w-9 items-center justify-center text-[#5f6c61] active:scale-90"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>

          <button
            type="button"
            onClick={handleAdd}
            disabled={!activeSize}
            aria-label={`أضف ${product.name} للطلب`}
            className={
              'flex h-11 w-full items-center justify-center gap-1.5 rounded-full px-4 text-sm font-bold transition-colors active:scale-95 disabled:opacity-40 sm:w-auto ' +
              (justAdded ? 'bg-[#2f805e] text-white' : 'bg-[#f29a4a] text-[#392313] hover:bg-[#f5aa63]')
            }
          >
            <ShoppingBag className="h-4 w-4" aria-hidden="true" />
            {justAdded ? 'أُضيف' : 'أضف'}
          </button>
        </div>
      </div>
      </div>
    </article>
  )
}
