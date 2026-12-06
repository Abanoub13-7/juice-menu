import { forwardRef, useEffect, useMemo, useState } from 'react'
import type { Category, Product } from '../types/menu'
import ProductCard from './ProductCard'
import CategoryHeader from './CategoryHeader'
import { useLanguage } from '../lib/language'

interface ProductGridProps {
  categories: Category[]
  registerSection: (id: string, el: HTMLElement | null) => void
}

/** Categories mounted in the first paint. A full menu is 200+ product cards, and mounting
 * all of them at once is what makes the first seconds on a weak phone feel stuck. */
const FIRST_BATCH = 3
const BATCH = 3

type IdleWindow = Window & {
  requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number
  cancelIdleCallback?: (id: number) => void
}

function nextIdle(callback: () => void): () => void {
  const idle = window as IdleWindow
  if (typeof idle.requestIdleCallback === 'function') {
    const id = idle.requestIdleCallback(callback, { timeout: 400 })
    return () => idle.cancelIdleCallback?.(id)
  }
  const timer = window.setTimeout(callback, 120)
  return () => window.clearTimeout(timer)
}

/** How many columns the menu shows: the same steps the old grid used, read here so the
 *  products can be split into columns the browser lays out independently. */
function useColumnCount(): number {
  const read = () => {
    if (typeof window === 'undefined') return 1
    if (window.matchMedia('(min-width: 1024px)').matches) return 3
    return window.matchMedia('(min-width: 640px)').matches ? 2 : 1
  }
  const [count, setCount] = useState(read)
  useEffect(() => {
    const wide = window.matchMedia('(min-width: 1024px)')
    const mid = window.matchMedia('(min-width: 640px)')
    const update = () => setCount(read())
    update()
    wide.addEventListener('change', update)
    mid.addEventListener('change', update)
    return () => {
      wide.removeEventListener('change', update)
      mid.removeEventListener('change', update)
    }
  }, [])
  return count
}

/**
 * Products in independent columns.
 *
 * A CSS grid row is as tall as its tallest card, so opening one product's options left a
 * dead gap under the card beside it. Here each column flows on its own: only the column
 * holding the open card grows. Products are dealt out one per column in turn, so the
 * reading order on screen stays the same as the grid's.
 */
function ProductColumns({ products }: { products: Product[] }) {
  const count = useColumnCount()
  const columns = useMemo(() => {
    const out: Product[][] = Array.from({ length: count }, () => [])
    products.forEach((product, index) => out[index % count].push(product))
    return out
  }, [products, count])

  return (
    <div className="flex items-start gap-2.5">
      {columns.map((column, index) => (
        <div key={index} className="flex min-w-0 flex-1 flex-col gap-2.5">
          {column.map((product) => (
            <ProductCard key={product.id} product={product} />
          ))}
        </div>
      ))}
    </div>
  )
}

const ProductGrid = forwardRef<HTMLDivElement, ProductGridProps>(function ProductGrid(
  { categories, registerSection },
  ref,
) {
  // The first categories paint with the page; the rest follow in small batches whenever the
  // phone is idle, so the menu is complete long before anyone scrolls to it but never blocks
  // the first screen.
  const { pick } = useLanguage()
  const [mounted, setMounted] = useState(FIRST_BATCH)
  useEffect(() => {
    if (mounted >= categories.length) return
    return nextIdle(() => setMounted((current) => Math.min(current + BATCH, categories.length)))
  }, [mounted, categories.length])

  const shown = categories.slice(0, mounted)

  return (
    <div ref={ref} className="mx-auto max-w-6xl px-4 pb-28 pt-6 sm:px-6">
      {shown.map((cat) => (
        <section
          key={cat.id}
          id={`cat-${cat.id}`}
          ref={(el: HTMLElement | null) => registerSection(cat.id, el)}
          className="scroll-mt-[140px] mb-12"
          aria-labelledby={`cat-${cat.id}-heading`}
        >
          <CategoryHeader category={cat} />

          {cat.products && cat.products.length > 0 && <ProductColumns products={cat.products} />}

          {cat.subcategories?.map((sub) => (
              <div key={sub.id} className="mb-8 last:mb-0">
              <h3 className="mb-3 text-[15px] font-bold text-muted-42">{pick(sub.nameEn, sub.name)}</h3>
              <ProductColumns products={sub.products} />
            </div>
          ))}
        </section>
      ))}
    </div>
  )
})

export default ProductGrid
