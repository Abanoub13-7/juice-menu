import { memo, useState } from 'react'
import { ChevronDown, Minus, Plus, ShoppingBag } from 'lucide-react'
import type { Product } from '../types/menu'
import { useCart } from '../context/CartContext'
import SizeSelector from './SizeSelector'
import { MAX_QUANTITY } from '../context/CartContext'
import { useLanguage } from '../lib/language'

interface ProductCardProps {
  product: Product
}

function ProductCard({ product }: ProductCardProps) {
  const { addLine, addonsForProduct } = useCart()
  const { t, pick, money } = useLanguage()
  const [selectedSize, setSelectedSize] = useState(product.sizes[0]?.label ?? '')
  const [selectedAddonIds, setSelectedAddonIds] = useState<string[]>([])
  const [addonsExpanded, setAddonsExpanded] = useState(false)
  const [quantity, setQuantity] = useState(1)
  const [notes, setNotes] = useState('')
  const [expanded, setExpanded] = useState(false)
  const [justAdded, setJustAdded] = useState(false)

  const activeSize = product.sizes.find((s) => s.label === selectedSize) ?? product.sizes[0]
  // The owner decides per product, and per size, which add-ons are offered.
  const productAddons = addonsForProduct(product.id, activeSize?.label ?? '')
  const selectedAddons = productAddons.filter((addon) => selectedAddonIds.includes(addon.id))
  const addonsTotal = selectedAddons.reduce((sum, addon) => sum + addon.price, 0)
  const unitTotal = (activeSize?.price ?? 0) + addonsTotal

  function handleAdd() {
    if (!activeSize) return
    addLine({
      productId: product.id,
      productName: product.name,
      sizeLabel: activeSize.label,
      unitPrice: activeSize.price,
      quantity,
      notes,
      addons: selectedAddons.map(({ id, name, price }) => ({ id, name, price })),
    })
    setQuantity(1)
    setNotes('')
    setSelectedAddonIds([])
    setAddonsExpanded(false)
    setJustAdded(true)
    window.setTimeout(() => setJustAdded(false), 1400)
  }

  return (
    <article className="min-w-0 rounded-[16px] border border-line bg-white shadow-[0_5px_16px_rgba(56,44,24,0.05)] transition-shadow duration-200 hover:shadow-[0_8px_20px_rgba(56,44,24,0.09)]">
      <button type="button" onClick={() => setExpanded((value) => !value)} aria-expanded={expanded} className="flex w-full items-center justify-between gap-3 p-3.5 text-right">
        <span className="min-w-0">
          <span className="flex min-w-0 items-center gap-2">
            <span className="block min-w-0 truncate font-bold text-[15px] leading-snug text-ink">{pick(product.nameEn, product.name)}</span>
            {product.seasonalPrice && <span className="shrink-0 rounded-full border border-accent-84 bg-accent-96 px-2 py-0.5 text-[10px] font-bold text-accent-ink-36">{t('seasonal')}</span>}
          </span>
          {product.ingredients && <span className="mt-0.5 block truncate text-[11px] text-muted-50">{pick(product.ingredientsEn, product.ingredients)}</span>}
        </span>
        <span className="shrink-0 rounded-full bg-paper-93b px-2.5 py-1 text-xs font-extrabold text-brand-strong">{money(activeSize?.price ?? 0)}</span>
      </button>
      <div className={`grid transition-[grid-template-rows,opacity] duration-200 ease-out ${expanded ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0'}`}>
        <div className="overflow-hidden"><div className="flex flex-col gap-3 border-t border-paper-90 px-3.5 pb-3.5 pt-3">
        <div className="min-w-0">
            {product.ingredients && (
              <p className="sr-only">{pick(product.ingredientsEn, product.ingredients)}</p>
            )}
            {product.needsReview && (
              <p className="mt-1 inline-flex items-center gap-1 rounded bg-accent-95 px-1.5 py-0.5 text-[10.5px] font-semibold text-accent-51">
                {t('reviewNeeded')}
              </p>
            )}
        </div>
      <div className="flex flex-col gap-3">
        <SizeSelector sizes={product.sizes} selectedLabel={activeSize?.label ?? ''} onSelect={(label) => { setSelectedSize(label); setSelectedAddonIds((current) => current.filter((id) => addonsForProduct(product.id, label).some((addon) => addon.id === id))) }} />

        {productAddons.length > 0 && (
          <section className="overflow-hidden rounded-xl border border-line bg-paper-97">
            <button type="button" onClick={() => setAddonsExpanded((value) => !value)} aria-expanded={addonsExpanded} className="flex min-h-12 w-full items-center justify-between gap-3 px-3 py-2.5 text-right">
              <span className="min-w-0"><span className="block text-xs font-extrabold text-muted-35">{t('optionalAddons')}</span><span className="mt-0.5 block text-[10px] text-muted-50">{selectedAddons.length ? `${t('addonsChosen')} ${selectedAddons.length} · ${money(addonsTotal)}` : t('addonsNone')}</span></span>
              <span className="flex shrink-0 items-center gap-2 rounded-full bg-white px-3 py-1.5 text-[11px] font-bold text-brand-strong"><Plus className="h-3.5 w-3.5" aria-hidden="true" /> {addonsExpanded ? t('addonsClose') : t('addonsPick')} <ChevronDown className={`h-4 w-4 transition-transform ${addonsExpanded ? 'rotate-180' : ''}`} aria-hidden="true" /></span>
            </button>
            {addonsExpanded && <fieldset className="border-t border-line p-3">
              <legend className="sr-only">اختر الإضافات الاختيارية</legend>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {productAddons.map((addon) => {
                  const checked = selectedAddonIds.includes(addon.id)
                  return (
                    <label key={addon.id} className={"flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border px-2.5 py-2 text-xs transition " + (checked ? 'border-brand bg-brand-94' : 'border-line bg-white')}>
                      <input type="checkbox" checked={checked} onChange={() => setSelectedAddonIds((current) => checked ? current.filter((id) => id !== addon.id) : [...current, addon.id])} className="h-4 w-4 shrink-0 accent-brand" />
                      <span className="min-w-0 flex-1 font-bold text-ink">{pick(addon.nameEn, addon.name)}</span>
                      <span className="shrink-0 font-extrabold text-brand-strong">+{money(addon.price)}</span>
                    </label>
                  )
                })}
              </div>
              {addonsTotal > 0 && <p className="mt-2 text-[11px] font-bold text-brand-strong">{t('addonsTotal')}: {money(addonsTotal)}</p>}
            </fieldset>}
          </section>
        )}

        <label className="block">
          <span className="sr-only">{t('notes')}</span>
          <textarea
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
            maxLength={500}
            rows={2}
            placeholder={t('notes')}
            className="block w-full resize-none rounded-xl border border-line bg-paper-97 px-3 py-2 text-[12px] leading-5 text-ink outline-none placeholder:text-muted-61 focus:border-brand focus:ring-2 focus:ring-brand/10"
          />
        </label>

        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center rounded-full border border-line-86b bg-paper-97">
            <button
              type="button"
              onClick={() => setQuantity((q) => Math.max(1, q - 1))}
              aria-label={t('decrease')}
              className="flex h-9 w-9 items-center justify-center text-muted-40 active:scale-90"
            >
              <Minus className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
            <span className="w-5 text-center text-sm font-bold text-ink" aria-live="polite">
              {quantity}
            </span>
            <button
              type="button"
              onClick={() => setQuantity((q) => Math.min(MAX_QUANTITY, q + 1))}
              aria-label={t('increase')}
              className="flex h-9 w-9 items-center justify-center text-muted-40 active:scale-90"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>

          <button
            type="button"
            onClick={handleAdd}
            disabled={!activeSize}
            aria-label={`${t('add')} ${pick(product.nameEn, product.name)}`}
            className={
              'flex h-10 min-w-[106px] items-center justify-center gap-1.5 rounded-full px-4 text-sm font-bold transition-colors active:scale-95 disabled:opacity-40 ' +
              (justAdded ? 'bg-brand text-white' : 'bg-accent text-on-accent hover:bg-accent-67')
            }
          >
            <ShoppingBag className="h-4 w-4" aria-hidden="true" />
            {justAdded ? t('added') : t('add')}
            {!justAdded && <span className="text-[11px] opacity-80">{money(unitTotal)}</span>}
          </button>
        </div>
      </div></div></div></div>
    </article>
  )
}

export default memo(ProductCard)
