import { forwardRef } from 'react'
import type { Category } from '../types/menu'
import ProductCard from './ProductCard'

interface ProductGridProps {
  categories: Category[]
  registerSection: (id: string, el: HTMLElement | null) => void
}

const ProductGrid = forwardRef<HTMLDivElement, ProductGridProps>(function ProductGrid(
  { categories, registerSection },
  ref,
) {
  return (
    <div ref={ref} className="mx-auto max-w-2xl px-4 pb-10 pt-4">
      {categories.map((cat) => (
        <section
          key={cat.id}
          id={`cat-${cat.id}`}
          ref={(el: HTMLElement | null) => registerSection(cat.id, el)}
          className="scroll-mt-[116px] mb-8"
          aria-labelledby={`cat-${cat.id}-heading`}
        >
          <h2 id={`cat-${cat.id}-heading`} className="font-display text-xl text-gold-300 mb-1">
            {cat.name}
          </h2>
          <div className="h-px w-14 bg-gold-400/50 mb-3" />

          {cat.products && cat.products.length > 0 && (
            <div className="flex flex-col gap-2">
              {cat.products.map((product) => (
                <ProductCard key={product.id} product={product} visualKey={cat.id} />
              ))}
            </div>
          )}

          {cat.subcategories?.map((sub) => (
            <div key={sub.id} className="mb-5 last:mb-0">
              <h3 className="text-[13px] font-bold text-cream/70 mb-2">{sub.name}</h3>
              <div className="flex flex-col gap-2">
                {sub.products.map((product) => (
                  <ProductCard key={product.id} product={product} visualKey={sub.id} />
                ))}
              </div>
            </div>
          ))}
        </section>
      ))}
    </div>
  )
})

export default ProductGrid
