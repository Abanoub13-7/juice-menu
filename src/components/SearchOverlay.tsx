import { useEffect, useRef, useState } from 'react'
import { Search, X } from 'lucide-react'
import type { SearchableProduct } from '../data/menu'
import { useLanguage } from '../lib/language'
import type { Category } from '../types/menu'
import { textMatches } from '../utils/search'
import ProductCard from './ProductCard'
import { useOverlayLock } from '../lib/overlayLock'

interface SearchOverlayProps {
  categories: Category[]
  onClose: () => void
}

function flattenCategories(categories: Category[]): SearchableProduct[] {
  const products: SearchableProduct[] = []
  for (const category of categories) {
    for (const product of category.products ?? []) {
      products.push({ product, categoryId: category.id, categoryName: category.name, categoryNameEn: category.nameEn })
    }
    for (const subcategory of category.subcategories ?? []) {
      for (const product of subcategory.products) {
        products.push({
          product,
          categoryId: category.id,
          categoryName: category.name,
          categoryNameEn: category.nameEn,
          subcategoryId: subcategory.id,
          subcategoryName: subcategory.name,
          subcategoryNameEn: subcategory.nameEn,
        })
      }
    }
  }
  return products
}

export default function SearchOverlay({ categories, onClose }: SearchOverlayProps) {
  // The page behind does not scroll or take a drag while this is open.
  useOverlayLock()
  const { t, pick } = useLanguage()
  const [query, setQuery] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)
  const allProducts = flattenCategories(categories)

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
        ({ product, categoryName, categoryNameEn, subcategoryName, subcategoryNameEn }) =>
          // Arabic fields always match, whatever language the page is in. The English
          // fields are matched in addition, so typing either language finds the product.
          textMatches(product.name, query) ||
          (product.ingredients && textMatches(product.ingredients, query)) ||
          textMatches(categoryName, query) ||
          (subcategoryName && textMatches(subcategoryName, query)) ||
          (product.nameEn && textMatches(product.nameEn, query)) ||
          (product.ingredientsEn && textMatches(product.ingredientsEn, query)) ||
          (categoryNameEn && textMatches(categoryNameEn, query)) ||
          (subcategoryNameEn && textMatches(subcategoryNameEn, query)),
      )
    : []

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t('searchMenu')}
      className="fixed inset-0 z-40 flex flex-col bg-paper"
    >
      <div className="flex items-center gap-2 border-b border-line px-4 py-4">
        <Search className="h-5 w-5 shrink-0 text-brand-strong" aria-hidden="true" />
        <input
          ref={inputRef}
          type="search"
          inputMode="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t('searchPlaceholder')}
          className="min-w-0 flex-1 appearance-none bg-transparent text-ink placeholder:text-muted-64 outline-none text-[16px] md:text-[15px] [&::-webkit-search-cancel-button]:hidden"
        />
        {/* Two round X buttons side by side read as one control twice. Clearing the
            words is a different job from closing the search, so it says so in words. */}
        {query && (
          <button
            type="button"
            onClick={() => setQuery('')}
            className="me-1 shrink-0 rounded-full px-2.5 py-1 text-[12px] font-bold text-muted-43 hover:bg-paper-92 active:scale-95"
          >
            {t('searchClear')}
          </button>
        )}
        <button
          type="button"
          onClick={onClose}
          aria-label={t('searchClose')}
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border-s border-line ps-2 text-muted-43 hover:bg-paper-92 active:scale-95"
        >
          <X className="h-5 w-5" aria-hidden="true" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto overscroll-contain px-4 py-3">
        {!query.trim() && (
          <p className="text-center text-sm text-muted-55 mt-10">{t('searchHint')}</p>
        )}

        {query.trim() && results.length === 0 && (
          <p className="text-center text-sm text-muted-55 mt-10">{t('searchEmpty')}</p>
        )}

        {results.length > 0 && (
          <div className="flex flex-col gap-2 pb-6">
            {results.map(({ product, categoryName, categoryNameEn }, index) => {
              const label = pick(categoryNameEn, categoryName)
              const previous = results[index - 1]
              const previousLabel = previous ? pick(previous.categoryNameEn, previous.categoryName) : null
              // One heading per run of results from the same menu section. The section name
              // over every card was the same sentence repeated down the page.
              return (
                <div key={product.id}>
                  {label !== previousLabel && (
                    <p className="mt-2 text-[11px] font-semibold text-accent-ink">{label}</p>
                  )}
                  <ProductCard product={product} />
                </div>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}
