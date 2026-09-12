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
    <article className="flex flex-col gap-2.5 rounded-xl bg-teal-800/60 px-3.5 py-3 shadow-card border border-white/5">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-3 min-w-0 flex-1">
          <CategoryTile visualKey={visualKey} />
          <div className="min-w-0 flex-1 pt-0.5">
            <h3 className="font-bold text-[15px] text-cream leading-snug">{product.name}</h3>
            {product.ingredients && (
              <p className="mt-0.5 text-[12.5px] text-cream/60 leading-snug">{product.ingredients}</p>
            )}
            {product.needsReview && (
              <p className="mt-1 inline-flex items-center gap-1 rounded bg-clay-500/20 px-1.5 py-0.5 text-[10.5px] text-clay-500/90 font-semibold">
                السعر قيد المراجعة اليدوية
              </p>
            )}
          </div>
        </div>
      </div>

      <div className="flex items-end justify-between gap-3">
        <SizeSelector sizes={product.sizes} selectedLabel={activeSize?.label ?? ''} onSelect={setSelectedSize} />

        <div className="flex items-center gap-2 shrink-0">
          <div className="flex items-center rounded-full bg-teal-950/50 border border-white/10">
            <button
              type="button"
              onClick={() => setQuantity((q) => Math.max(1, q - 1))}
              aria-label="إنقاص الكمية"
              className="flex h-8 w-8 items-center justify-center text-cream/80 active:scale-90"
            >
              <Minus className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
            <span className="w-5 text-center text-sm font-bold text-cream" aria-live="polite">
              {quantity}
            </span>
            <button
              type="button"
              onClick={() => setQuantity((q) => Math.min(MAX_QUANTITY, q + 1))}
              aria-label="زيادة الكمية"
              className="flex h-8 w-8 items-center justify-center text-cream/80 active:scale-90"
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
              'flex h-9 items-center gap-1.5 rounded-full px-3.5 text-sm font-bold transition-colors active:scale-95 disabled:opacity-40 ' +
              (justAdded ? 'bg-emerald-500 text-teal-950' : 'bg-gold-400 text-teal-950 hover:bg-gold-300')
            }
          >
            <ShoppingBag className="h-4 w-4" aria-hidden="true" />
            {justAdded ? 'أُضيف' : 'أضف'}
          </button>
        </div>
      </div>
    </article>
  )
}
