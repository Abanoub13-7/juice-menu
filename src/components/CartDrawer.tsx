import { useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useShopPath } from '../context/ShopContext'
import { Minus, Plus, Trash2, X } from 'lucide-react'
import { useCart } from '../context/CartContext'
import { createOrder, OrderError } from '../lib/orders'
import { isSupabaseConfigured } from '../lib/supabase'
import { rememberCustomerOrder } from '../lib/customerOrderStorage'
import { useLanguage } from '../lib/language'
import type { TableSession } from '../lib/tables'

interface CartDrawerProps {
  onClose: () => void
  /** The visit the guest opened by scanning their table. Null on the plain link,
   *  where the cart still builds but the order cannot be sent. */
  tableSession: TableSession | null
}

export default function CartDrawer({ onClose, tableSession }: CartDrawerProps) {
  const { lines, subtotal, incrementLine, decrementLine, removeLine, clearCart, availableAddons, catalogNames, sizeLabelsEn } = useCart()
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const submitLock = useRef(false)
  const navigate = useNavigate()
  const p = useShopPath()
  const { t, tf, money, lang, pick } = useLanguage()

  async function handleConfirm() {
    if (submitLock.current) return
    submitLock.current = true
    setError(null)
    setSubmitting(true)
    try {
      const order = await createOrder(lines, tableSession?.session_id ?? null)
      // Persist only the unguessable recovery token and minimal display metadata.
      rememberCustomerOrder(order)
      clearCart()
      onClose()
      navigate(p('order'), { state: { token: order.public_token } })
    } catch (err) {
      if (err instanceof OrderError && err.code === 'table-closed') setError(t('tableClosedError'))
      else if (err instanceof OrderError && err.code === 'table-required') setError(t('tableRequiredError'))
      else setError(err instanceof OrderError ? err.userMessage : t('unexpectedError'))
    } finally {
      setSubmitting(false)
      submitLock.current = false
    }
  }

  return (
    <div role="dialog" aria-modal="true" aria-label={t('cartReview')} className="fixed inset-0 z-40 flex flex-col bg-paper">
      <div className="flex items-center justify-between border-b border-line px-4 py-4">
        <h2 className="font-display text-2xl font-bold text-ink">{t('cart')}</h2>
        <button
          type="button"
          onClick={onClose}
          aria-label={t('close')}
          className="flex h-9 w-9 items-center justify-center rounded-full text-muted-43 hover:bg-paper-92 active:scale-95"
        >
          <X className="h-5 w-5" aria-hidden="true" />
        </button>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
        {lines.length === 0 ? (
          <div className="mx-auto mt-16 max-w-xs text-center"><p className="text-sm text-muted-50">{t('cartEmpty')}</p></div>
        ) : (
          <div className="flex flex-col gap-2">
            {lines.map((line) => {
              // The name, the cup size and the add-ons follow the language, resolved from the
              // live menu so a renamed product shows its current name. The snapshot on the line
              // stays as the fallback for a product that has since left the menu.
              const live = catalogNames.get(line.productId + '__' + line.sizeLabel)
              const name = pick(live?.nameEn, live?.name ?? line.productName)
              const sizeText = lang === 'en' ? (sizeLabelsEn[line.sizeLabel] ?? line.sizeLabel) : line.sizeLabel
              const addonName = (addon: { id: string; name: string }) => {
                const current = availableAddons.find((item) => item.id === addon.id)
                return pick(current?.nameEn, current?.name ?? addon.name)
              }
              return (
              <div
                key={line.key}
                className="grid grid-cols-[minmax(0,1fr)_auto_auto_auto] items-center gap-2 rounded-[18px] border border-line bg-white px-3 py-3.5 shadow-sm sm:gap-3 sm:px-3.5"
              >
                <div className="min-w-0 flex-1">
                  <p className="break-words font-bold text-[14px] leading-snug text-ink">{name}</p>
                  <p className="text-[12px] text-accent-ink">
                    {sizeText} · {t('basePrice')} {money(line.unitPrice)}
                    {line.addons.length > 0 && ' + ' + t('extras') + ' ' + money(line.addons.reduce((sum, addon) => sum + addon.price, 0))}
                  </p>
                  {line.addons.length > 0 && (
                    <p className="mt-1 rounded-lg bg-brand-94 px-2 py-1 text-[11px] leading-5 text-brand-strong">
                      <span className="font-bold">{t('extras')}: </span>
                      {line.addons.map((addon) => addonName(addon) + ' (+' + money(addon.price) + ')').join(lang === 'en' ? ', ' : '، ')}
                    </p>
                  )}
                  {line.notes && (
                    <p className="mt-1.5 rounded-lg bg-paper-95 px-2 py-1 text-[11px] leading-5 text-muted">
                      <span className="font-bold text-muted-35">{t('lineNotes')}: </span>{line.notes}
                    </p>
                  )}
                </div>

                <div className="flex items-center rounded-full bg-paper-97 border border-line-86b shrink-0">
                  <button
                    type="button"
                    onClick={() => decrementLine(line.key)}
                    aria-label={t('decrease')}
                    className="flex h-8 w-8 items-center justify-center text-muted-40 active:scale-90"
                  >
                    <Minus className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                  <span className="w-5 text-center text-sm font-bold text-ink">{line.quantity}</span>
                  <button
                    type="button"
                    onClick={() => incrementLine(line.key)}
                    aria-label={t('increase')}
                    className="flex h-8 w-8 items-center justify-center text-muted-40 active:scale-90"
                  >
                    <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>

                <p className="w-14 shrink-0 text-end text-sm font-extrabold text-ink">
                  {(line.unitPrice + line.addons.reduce((sum, addon) => sum + addon.price, 0)) * line.quantity}
                </p>

                <button
                  type="button"
                  onClick={() => removeLine(line.key)}
                  aria-label={`${t('removeItem')} ${name}`}
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-accent-51 hover:bg-accent-95 active:scale-90"
                >
                  <Trash2 className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
              )
            })}
          </div>
        )}
      </div>

      {lines.length > 0 && (
        <div className="border-t border-line bg-white px-4 py-4">
          {!isSupabaseConfigured && (
            <p className="mb-2 rounded-lg bg-clay-500/15 px-3 py-2 text-[12.5px] text-clay-500/90 text-center">
              {t('ordersOffline')}
            </p>
          )}
          {error && (
            <p className="mb-2 rounded-lg bg-clay-500/15 px-3 py-2 text-[12.5px] text-clay-500/90 text-center">
              {error}
            </p>
          )}
          {tableSession ? (
            <p className="mb-2 text-center text-[12.5px] font-bold text-brand-strong">
              {tf('tableChip', { n: String(tableSession.table_number) })}
            </p>
          ) : (
            <p className="mb-2 rounded-lg bg-gold-300/25 px-3 py-2 text-center text-[12.5px] font-bold text-ink">
              {t('orderNeedsTable')}
            </p>
          )}
          <div className="flex items-center justify-between mb-3">
            <span className="text-sm text-muted-50">{t('total')}</span>
            <span className="font-display text-xl text-brand-strong">{money(subtotal)}</span>
          </div>
          <button
            type="button"
            onClick={handleConfirm}
            disabled={submitting || !isSupabaseConfigured || !tableSession}
            className="w-full rounded-[16px] bg-brand py-3.5 text-center font-bold text-on-brand transition-colors hover:bg-brand-29 active:scale-[0.98] disabled:opacity-40"
          >
            {submitting ? t('submitting') : t('submitOrder')}
          </button>
        </div>
      )}
    </div>
  )
}
