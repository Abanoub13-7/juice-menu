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
    <div ref={ref} className="mx-auto max-w-6xl px-4 pb-28 pt-6 sm:px-6">
      {categories.map((cat) => (
        <section
          key={cat.id}
          id={`cat-${cat.id}`}
          ref={(el: HTMLElement | null) => registerSection(cat.id, el)}
          className="scroll-mt-[140px] mb-12"
          aria-labelledby={`cat-${cat.id}-heading`}
        >
          <h2 id={`cat-${cat.id}-heading`} className="font-display text-2xl font-bold text-[#20352a] mb-1">
            {cat.name}
          </h2>
          <div className="mb-4 h-1 w-12 rounded-full bg-[#f29a4a]" />

          {cat.products && cat.products.length > 0 && (
            <div className="grid grid-cols-1 gap-3 min-[390px]:grid-cols-2 sm:grid-cols-3 lg:grid-cols-4">
              {cat.products.map((product) => (
                <ProductCard key={product.id} product={product} visualKey={cat.id} />
              ))}
            </div>
          )}

          {cat.subcategories?.map((sub) => (
              <div key={sub.id} className="mb-8 last:mb-0">
              <h3 className="mb-3 text-[15px] font-bold text-[#657266]">{sub.name}</h3>
              <div className="grid grid-cols-1 gap-3 min-[390px]:grid-cols-2 sm:grid-cols-3 lg:grid-cols-4">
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
