import { useEffect, useRef, useState } from 'react'
import { Search, X } from 'lucide-react'
import { getAllProducts } from '../data/menu'
import { textMatches } from '../utils/search'
import ProductCard from './ProductCard'

interface SearchOverlayProps {
  onClose: () => void
}

export default function SearchOverlay({ onClose }: SearchOverlayProps) {
  const [query, setQuery] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)
  const allProducts = useRef(getAllProducts()).current

  useEffect(() => {
    inputRef.current?.focus()
  }, [])

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onClose])

  const results = query.trim()
    ? allProducts.filter(
        ({ product, categoryName, subcategoryName }) =>
          textMatches(product.name, query) ||
          (product.ingredients && textMatches(product.ingredients, query)) ||
          textMatches(categoryName, query) ||
          (subcategoryName && textMatches(subcategoryName, query)),
      )
    : []

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="بحث في المنيو"
      className="fixed inset-0 z-40 flex flex-col bg-teal-900"
    >
      <div className="flex items-center gap-2 border-b border-white/10 px-4 py-3">
        <Search className="h-5 w-5 shrink-0 text-cream/50" aria-hidden="true" />
        <input
          ref={inputRef}
          type="search"
          inputMode="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="ابحث عن منتج، مثل مانجا أو لبن..."
          className="min-w-0 flex-1 bg-transparent text-cream placeholder:text-cream/40 outline-none text-[15px]"
        />
        {query && (
          <button
            type="button"
            onClick={() => setQuery('')}
            aria-label="مسح البحث"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-cream/60 hover:bg-teal-800 active:scale-95"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        )}
        <button
          type="button"
          onClick={onClose}
          aria-label="إغلاق البحث"
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-cream/70 hover:bg-teal-800 active:scale-95"
        >
          <X className="h-5 w-5" aria-hidden="true" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto px-4 py-3">
        {!query.trim() && (
          <p className="text-center text-sm text-cream/40 mt-10">اكتب اسم منتج أو مكوّن للبحث في المنيو كله</p>
        )}

        {query.trim() && results.length === 0 && (
          <p className="text-center text-sm text-cream/50 mt-10">لم نجد منتجات مطابقة لبحثك</p>
        )}

        {results.length > 0 && (
          <div className="flex flex-col gap-2 pb-6">
            {results.map(({ product, categoryId, categoryName, subcategoryId, subcategoryName }) => (
              <div key={product.id}>
                <p className="text-[11px] text-gold-300/70 font-semibold mb-1">
                  {categoryName}
                  {subcategoryName ? ` · ${subcategoryName}` : ''}
                </p>
                <ProductCard product={product} visualKey={subcategoryId ?? categoryId} />
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
