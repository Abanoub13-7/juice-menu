import { memo, useEffect, useRef, useState } from 'react'
import { Check, ChevronDown, Minus, Plus, ShoppingBag } from 'lucide-react'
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
  const [quantity, setQuantity] = useState(1)
  const [notes, setNotes] = useState('')
  const [expanded, setExpanded] = useState(false)
  const [justAdded, setJustAdded] = useState(false)
  // The open panel's contents are only in the page while the row is open, plus the 200ms it
  // takes to close. A full menu is 180+ cards, and keeping every one of their panels mounted
  // meant every card carried a size picker, a notes input and three buttons that the browser
  // still laid out and painted on every frame of a scroll or an expand - which is what made
  // opening a row feel heavy. The panel looks and animates exactly as before; it just is not
  // there while it is shut.
  const [panelMounted, setPanelMounted] = useState(false)
  const [panelOpen, setPanelOpen] = useState(false)
  const closeTimer = useRef<number | null>(null)

  useEffect(() => {
    // Mounted shut first, then opened on the next frame, so the row still grows with its
    // transition instead of appearing at full height.
    if (!expanded || !panelMounted) return
    const frame = window.requestAnimationFrame(() => setPanelOpen(true))
    return () => window.cancelAnimationFrame(frame)
  }, [expanded, panelMounted])

  useEffect(() => () => { if (closeTimer.current !== null) window.clearTimeout(closeTimer.current) }, [])

  function toggleExpanded() {
    if (closeTimer.current !== null) {
      window.clearTimeout(closeTimer.current)
      closeTimer.current = null
    }
    if (expanded) {
      setExpanded(false)
      setPanelOpen(false)
      // Kept for the closing transition, then dropped.
      closeTimer.current = window.setTimeout(() => { setPanelMounted(false); closeTimer.current = null }, 220)
      return
    }
    setPanelMounted(true)
    setExpanded(true)
  }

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
    setJustAdded(true)
    window.setTimeout(() => setJustAdded(false), 1400)
  }

  return (
    <article className="min-w-0 overflow-hidden rounded-[16px] border border-line bg-white shadow-[0_5px_16px_rgba(56,44,24,0.05)] transition-shadow duration-200 hover:shadow-[0_8px_20px_rgba(56,44,24,0.09)] motion-reduce:transition-none">
      {/* Open, the row gives the name the whole width and moves the price and the
          seasonal chip onto their own line underneath, so a long name is never
          squeezed into an ellipsis by the money beside it. Closed, it stays one line:
          the name truncates there, which is what keeps every row the same height. */}
      <button
        type="button"
        onClick={toggleExpanded}
        aria-expanded={expanded}
        className={'w-full px-3 py-3 text-start ' + (expanded ? 'flex flex-col items-stretch gap-2' : 'flex items-center justify-between gap-3')}
      >
        <span className="min-w-0 flex-1">
          <span className={'block font-bold text-[15px] leading-snug text-ink ' + (expanded ? 'break-words' : 'truncate')}>{pick(product.nameEn, product.name)}</span>
          {product.ingredients && (
            <span className={'mt-0.5 block text-[11px] text-muted-50 ' + (expanded ? 'break-words' : 'truncate')}>
              {pick(product.ingredientsEn, product.ingredients)}
            </span>
          )}
        </span>
        <span className={'flex min-w-0 items-center gap-1.5 ' + (expanded ? 'justify-between' : 'shrink-0')}>
          {product.seasonalPrice && (
            <span className="shrink-0 rounded-full border border-accent-84 bg-accent-96 px-2 py-0.5 text-[10px] font-bold text-accent-ink-36">{t('seasonal')}</span>
          )}
          <span className="flex shrink-0 items-center gap-1.5">
            <span className="rounded-full bg-paper-93b px-2.5 py-1 text-xs font-extrabold text-brand-strong transition-colors duration-150 motion-reduce:transition-none">{money(activeSize?.price ?? 0)}</span>
            <ChevronDown className={'h-4 w-4 text-muted-61 transition-transform duration-200 ease-out motion-reduce:transition-none ' + (expanded ? 'rotate-180' : '')} aria-hidden="true" />
          </span>
        </span>
      </button>
      {panelMounted && <div className={`grid transition-[grid-template-rows,opacity] duration-200 ease-out motion-reduce:transition-none ${panelOpen ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0'}`}>
        <div className="overflow-hidden"><div className={"flex flex-col gap-2.5 border-t border-paper-90 px-3 pb-3 pt-2.5 transition-transform duration-200 ease-out motion-reduce:transition-none " + (panelOpen ? 'translate-y-0' : '-translate-y-1')}>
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
      <div className="flex flex-col gap-2.5">
        <SizeSelector sizes={product.sizes} selectedLabel={activeSize?.label ?? ''} onSelect={(label) => { setSelectedSize(label); setSelectedAddonIds((current) => current.filter((id) => addonsForProduct(product.id, label).some((addon) => addon.id === id))) }} />

        {productAddons.length > 0 && (
          <div className="min-w-0">
            <p className="mb-1.5 flex items-baseline justify-between gap-2 text-[10px] font-bold text-muted-50">
              <span>{t('optionalAddons')}</span>
              {selectedAddons.length > 0 && <span className="text-brand-strong">{money(addonsTotal)}</span>}
            </p>
            <div className="flex flex-wrap gap-1.5">
              {productAddons.map((addon) => {
                const checked = selectedAddonIds.includes(addon.id)
                const label = pick(addon.nameEn, addon.name)
                return (
                  <button
                    key={addon.id}
                    type="button"
                    aria-pressed={checked}
                    aria-label={`${label} +${money(addon.price)}`}
                    onClick={() => setSelectedAddonIds((current) => checked ? current.filter((id) => id !== addon.id) : [...current, addon.id])}
                    className={
                      'flex h-8 items-center gap-1 rounded-full border px-2 text-[11px] font-bold transition-colors duration-150 motion-reduce:transition-none ' +
                      (checked ? 'border-brand bg-brand-94 text-brand-strong' : 'border-line bg-white text-muted-40 active:bg-paper-97')
                    }
                  >
                    <span className={'flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-[4px] border ' + (checked ? 'border-brand bg-brand text-white' : 'border-line-86b bg-white')}>
                      {checked && <Check className="h-2.5 w-2.5" aria-hidden="true" />}
                    </span>
                    <span className="max-w-[7.5rem] truncate">{label}</span>
                    <span className="shrink-0 opacity-75">+{money(addon.price)}</span>
                  </button>
                )
              })}
            </div>
          </div>
        )}

        <label className="block">
          <span className="sr-only">{t('notes')}</span>
          <input
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
            maxLength={500}
            placeholder={t('notes')}
            className="block h-10 w-full rounded-lg border border-line bg-paper-97 px-2.5 text-[16px] text-ink outline-none placeholder:text-muted-61 focus:border-brand focus:ring-2 focus:ring-brand/10"
          />
        </label>

        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center rounded-full border border-line-86b bg-paper-97">
            <button
              type="button"
              onClick={() => setQuantity((q) => Math.max(1, q - 1))}
              aria-label={t('decrease')}
              className="flex h-8 w-8 items-center justify-center text-muted-40 active:scale-90 motion-reduce:transform-none"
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
              className="flex h-8 w-8 items-center justify-center text-muted-40 active:scale-90 motion-reduce:transform-none"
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
              'flex h-9 min-w-[104px] items-center justify-center gap-1.5 rounded-full px-4 text-sm font-bold transition-colors duration-150 active:scale-95 disabled:opacity-40 motion-reduce:transform-none ' +
              (justAdded ? 'bg-brand text-white' : 'bg-accent text-on-accent hover:bg-accent-67')
            }
          >
            <ShoppingBag className="h-4 w-4" aria-hidden="true" />
            {justAdded ? t('added') : t('add')}
            {!justAdded && <span className="text-[11px] opacity-80">{money(unitTotal)}</span>}
          </button>
        </div>
      </div></div></div></div>}
    </article>
  )
}

export default memo(ProductCard)
