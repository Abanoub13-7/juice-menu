import { useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useShopPath } from '../context/ShopContext'
import { MapPin, Minus, Plus, Trash2, X } from 'lucide-react'
import { useCart } from '../context/CartContext'
import { createOrder, OrderError } from '../lib/orders'
import { DeliveryError, isEgyptianMobile, normalizeEgyptianMobile, placeDeliveryOrder, type DeliveryLocation, type PublicDelivery } from '../lib/delivery'
import { isSupabaseConfigured } from '../lib/supabase'
import { rememberCustomerOrder } from '../lib/customerOrderStorage'
import { useLanguage } from '../lib/language'
import type { TableSession } from '../lib/tables'

const CART_MODE_KEY = 'juice-menu-cart-mode'

/** The way the guest last chose to send, so reopening the cart keeps their answer. */
function readCartMode(): 'table' | 'delivery' | null {
  try {
    const stored = window.sessionStorage.getItem(CART_MODE_KEY)
    return stored === 'table' || stored === 'delivery' ? stored : null
  } catch {
    return null
  }
}

interface CartDrawerProps {
  onClose: () => void
  /** The visit the guest opened by scanning their table. Null on the plain link,
   *  where the cart still builds but a table order cannot be sent. */
  tableSession: TableSession | null
  /** The shop's delivery settings, when it delivers at all. Null hides delivery
   *  completely, so a shop that does not deliver looks exactly as it did. */
  delivery: PublicDelivery | null
}

export default function CartDrawer({ onClose, tableSession, delivery }: CartDrawerProps) {
  const { lines, subtotal, incrementLine, decrementLine, removeLine, clearCart, availableAddons, catalogNames, sizeLabelsEn } = useCart()
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const submitLock = useRef(false)
  const navigate = useNavigate()
  const p = useShopPath()
  const { t, tf, money, lang, pick } = useLanguage()

  // Which way this order leaves the shop. A guest at a table starts on the table;
  // a guest on the plain link starts on delivery when the shop delivers. The
  // choice sticks for the visit: closing and reopening the cart must not quietly
  // put a table back on an order the guest already chose to send as delivery.
  const delivering = Boolean(delivery?.enabled)
  const [mode, setModeState] = useState<'table' | 'delivery'>(() => {
    const stored = readCartMode()
    if (stored === 'delivery' && delivering) return 'delivery'
    if (stored === 'table' && tableSession) return 'table'
    return delivering && !tableSession ? 'delivery' : 'table'
  })
  const setMode = (next: 'table' | 'delivery') => {
    setModeState(next)
    try { window.sessionStorage.setItem(CART_MODE_KEY, next) } catch { /* private mode */ }
  }

  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const [phoneTouched, setPhoneTouched] = useState(false)
  const [address, setAddress] = useState('')
  const [areaId, setAreaId] = useState(delivery?.areas?.[0]?.id ?? '')
  const [payment, setPayment] = useState<'cash' | 'vodafone_cash'>(delivery?.payment_cash === false ? 'vodafone_cash' : 'cash')
  const [location, setLocation] = useState<DeliveryLocation | null>(null)
  const [locating, setLocating] = useState(false)
  const [locError, setLocError] = useState<string | null>(null)

  const L = (ar: string, en: string) => (lang === 'en' ? en : ar)
  const areas = delivery?.areas ?? []
  const area = areas.find((item) => item.id === areaId) ?? null
  // A shared pin decides the band on the server, so the page stops guessing a fee.
  const fee = mode === 'delivery' && !location ? Number(area?.fee ?? 0) : 0
  const minimum = Number(delivery?.minimum ?? 0)
  const total = subtotal + fee
  const belowMinimum = mode === 'delivery' && total < minimum
  const phoneOk = isEgyptianMobile(phone)
  const openNow = delivery?.today?.open_now !== false
  const cashOk = delivery?.payment_cash !== false
  const vodafoneOk = delivery?.payment_vodafone === true

  function shareLocation() {
    setLocError(null)
    if (!('geolocation' in navigator)) {
      setLocError(L('الجهاز ده مش بيدعم اللوكيشن', 'This device cannot share a location'))
      return
    }
    setLocating(true)
    navigator.geolocation.getCurrentPosition(
      (position) => {
        setLocation({ lat: Number(position.coords.latitude.toFixed(6)), lng: Number(position.coords.longitude.toFixed(6)) })
        setLocating(false)
      },
      () => {
        setLocating(false)
        setLocError(L('مقدرناش نجيب اللوكيشن، اكتب العنوان أو جرّب تاني', 'Could not get your location. Type the address or try again.'))
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 },
    )
  }

  async function handleConfirm() {
    if (submitLock.current) return
    setError(null)

    if (mode === 'delivery') {
      if (name.trim().length < 2) return setError(L('اكتب اسمك', 'Enter your name'))
      if (!phoneOk) {
        setPhoneTouched(true)
        return setError(L('راجع رقم الموبايل', 'Check the phone number'))
      }
      if (address.trim().length < 5) return setError(L('اكتب العنوان بالتفصيل', 'Enter the full address'))
      if (!areaId && !location) return setError(L('اختار المنطقة أو ابعت مكانك', 'Choose your area or share your pin'))
      if (belowMinimum) return setError(L('الطلب أقل من الحد الأدنى للتوصيل', 'Order is below the delivery minimum'))
      if (payment === 'vodafone_cash' && !vodafoneOk) return setError(L('فودافون كاش مش متاح', 'Vodafone Cash is not available'))
      if (payment === 'cash' && !cashOk) return setError(L('الدفع كاش مش متاح', 'Cash is not available'))
    }

    submitLock.current = true
    setSubmitting(true)
    try {
      if (mode === 'delivery') {
        const order = await placeDeliveryOrder({
          lines,
          name,
          phone: normalizeEgyptianMobile(phone),
          address,
          areaId,
          payment,
          location,
        })
        rememberCustomerOrder(order)
        clearCart()
        onClose()
        navigate(p('order'), { state: { token: order.public_token } })
        return
      }
      const order = await createOrder(lines, tableSession?.session_id ?? null)
      // Persist only the unguessable recovery token and minimal display metadata.
      rememberCustomerOrder(order)
      clearCart()
      onClose()
      navigate(p('order'), { state: { token: order.public_token } })
    } catch (err) {
      if (err instanceof DeliveryError) setError(err.userMessage)
      else if (err instanceof OrderError && err.code === 'table-closed') setError(t('tableClosedError'))
      else if (err instanceof OrderError && err.code === 'table-required') setError(t('tableRequiredError'))
      else setError(err instanceof OrderError ? err.userMessage : t('unexpectedError'))
    } finally {
      setSubmitting(false)
      submitLock.current = false
    }
  }

  const canSubmit = !submitting && isSupabaseConfigured && (mode === 'delivery' ? openNow : Boolean(tableSession))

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

        {/* Delivery details live under the lines: the guest fills them once and the
            fee and the total update as they pick an area. */}
        {lines.length > 0 && delivering && mode === 'delivery' && (
          <div className="mt-3 flex flex-col gap-2 rounded-[18px] border border-line bg-white p-3">
            {!openNow && (
              <p role="status" className="rounded-xl bg-amber-100 px-3 py-2 text-[12px] font-bold text-amber-900">
                {L('التوصيل مقفول دلوقتي، جرّب في مواعيد العمل.', 'Delivery is closed right now. Try again during opening hours.')}
              </p>
            )}
            <label className="flex flex-col gap-1">
              <span className="text-[11px] font-bold text-muted-55">{L('الاسم', 'Name')}</span>
              <input value={name} onChange={(event) => setName(event.target.value)} autoComplete="name" className="h-11 rounded-xl border border-line bg-white px-3 text-sm font-bold text-ink outline-none focus:border-brand" />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-[11px] font-bold text-muted-55">{L('الموبايل', 'Phone')}</span>
              <input
                value={phone}
                onChange={(event) => { setPhone(event.target.value); setPhoneTouched(true) }}
                onBlur={() => setPhoneTouched(true)}
                inputMode="tel"
                dir="ltr"
                autoComplete="tel"
                aria-invalid={phoneTouched && !phoneOk}
                className={'h-11 rounded-xl border bg-white px-3 text-sm font-bold text-ink outline-none ' + (phoneTouched && !phoneOk ? 'border-clay-500 focus:border-clay-500' : 'border-line focus:border-brand')}
              />
              {phoneTouched && !phoneOk && (
                <span role="alert" className="text-[11.5px] font-bold leading-5 text-clay-500">
                  {L('رقم الموبايل مش مظبوط — 11 رقم يبدأ بـ 010 أو 011 أو 012 أو 015', 'Enter a valid Egyptian mobile: 11 digits starting 010, 011, 012 or 015')}
                </span>
              )}
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-[11px] font-bold text-muted-55">{L('العنوان بالتفصيل', 'Full address')}</span>
              <textarea value={address} onChange={(event) => setAddress(event.target.value)} rows={2} className="rounded-xl border border-line bg-white px-3 py-2 text-sm font-bold text-ink outline-none focus:border-brand" />
            </label>

            {/* The pin is optional and rides beside the written address: the staff can
                open it on the map, and the written address still works without it. */}
            <div className="flex items-center justify-between gap-2 rounded-xl bg-paper-97 px-3 py-2">
              <span className="min-w-0 text-[11.5px] font-bold leading-5 text-muted">
                {location
                  ? L('اللوكيشن اتسجل مع الطلب', 'Your pin is attached')
                  : L('تقدر تبعت مكانك على الخريطة كمان', 'You can also share your pin')}
              </span>
              {location ? (
                <button type="button" onClick={() => setLocation(null)} className="shrink-0 rounded-full border border-line px-3 py-1.5 text-[11px] font-bold text-muted">
                  {L('إزالة', 'Remove')}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={shareLocation}
                  disabled={locating}
                  className="inline-flex shrink-0 items-center gap-1 rounded-full bg-brand px-3 py-1.5 text-[11px] font-bold text-on-brand disabled:opacity-50"
                >
                  <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
                  {locating ? L('بيجيب...', 'Locating...') : L('شارك اللوكيشن', 'Share location')}
                </button>
              )}
            </div>
            {locError && <p className="text-[11px] font-bold text-clay-500">{locError}</p>}

            {location ? (
              <p className="rounded-xl bg-brand-94 px-3 py-2 text-[11.5px] font-bold text-brand-strong">
                {L('المنطقة وأجرة التوصيل بتتحدد من مكانك', 'Your band and delivery fee come from your pin')}
              </p>
            ) : (
            <label className="flex flex-col gap-1">
              <span className="text-[11px] font-bold text-muted-55">{L('المنطقة', 'Area')}</span>
              <select
                value={areaId}
                onChange={(event) => setAreaId(event.target.value)}
                className="h-11 rounded-xl border border-line bg-white px-2 text-sm font-bold text-ink outline-none focus:border-brand"
              >
                <option value="">{L('اختار المنطقة', 'Choose your area')}</option>
                {areas.map((item) => (
                  <option key={item.id} value={item.id}>{item.name} — {money(Number(item.fee))}</option>
                ))}
              </select>
            </label>
            )}

            <div className="flex flex-col gap-1">
              <span className="text-[11px] font-bold text-muted-55">{L('طريقة الدفع', 'Payment')}</span>
              <div className="grid grid-cols-2 gap-2">
                {cashOk && (
                  <button type="button" onClick={() => setPayment('cash')} aria-pressed={payment === 'cash'} className={'min-h-11 rounded-xl border px-2 text-[12.5px] font-bold ' + (payment === 'cash' ? 'border-brand bg-brand text-on-brand' : 'border-line bg-white text-muted')}>
                    {L('كاش عند الاستلام', 'Cash on delivery')}
                  </button>
                )}
                {vodafoneOk && (
                  <button type="button" onClick={() => setPayment('vodafone_cash')} aria-pressed={payment === 'vodafone_cash'} className={'min-h-11 rounded-xl border px-2 text-[12.5px] font-bold ' + (payment === 'vodafone_cash' ? 'border-brand bg-brand text-on-brand' : 'border-line bg-white text-muted')}>
                    {L('فودافون كاش', 'Vodafone Cash')}
                  </button>
                )}
              </div>
              {payment === 'vodafone_cash' && delivery?.vodafone_number && (
                <p dir="ltr" className="rounded-lg bg-brand-94 px-2 py-1.5 text-center text-[12px] font-extrabold text-brand-strong">{delivery.vodafone_number}</p>
              )}
            </div>

            {delivery?.estimate && (
              <p className="text-[11.5px] font-bold text-muted">{L('وقت التوصيل التقريبي', 'Estimated delivery')}: {delivery.estimate}</p>
            )}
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

          {delivering && tableSession && (
            <div className="mb-2">
            <div className="grid grid-cols-2 gap-1.5 rounded-full bg-paper-97 p-1">
              <button type="button" onClick={() => setMode('table')} aria-pressed={mode === 'table'} className={'min-h-9 rounded-full text-[12.5px] font-bold ' + (mode === 'table' ? 'bg-white text-ink shadow-sm' : 'text-muted')}>
                {L('على الطاولة', 'At the table')}
              </button>
              <button type="button" onClick={() => setMode('delivery')} aria-pressed={mode === 'delivery'} className={'min-h-9 rounded-full text-[12.5px] font-bold ' + (mode === 'delivery' ? 'bg-white text-ink shadow-sm' : 'text-muted')}>
                {delivery?.name ?? L('توصيل', 'Delivery')}
              </button>
            </div>
            <p role="status" className={'mt-1.5 text-center text-[11.5px] font-bold leading-5 ' + (mode === 'delivery' ? 'text-brand-strong' : 'text-muted')}>
              {mode === 'delivery'
                ? L(`هيتبعت دليفري — طاولة ${tableSession.table_number} مش هتتحسب`, `Sending as delivery — table ${tableSession.table_number} is not used`)
                : L(`هيتبعت على طاولة ${tableSession.table_number}`, `Sending to table ${tableSession.table_number}`)}
            </p>
            </div>
          )}

          {mode === 'table' ? (
            tableSession ? (
              <p className="mb-2 text-center text-[12.5px] font-bold text-brand-strong">
                {tf('tableChip', { n: String(tableSession.table_number) })}
              </p>
            ) : (
              <p className="mb-2 rounded-lg bg-gold-300/25 px-3 py-2 text-center text-[12.5px] font-bold text-ink">
                {delivering ? L('اختار التوصيل، أو امسح كود الطاولة لو قاعد في المحل.', 'Choose delivery, or scan your table code if you are sitting in.') : t('orderNeedsTable')}
              </p>
            )
          ) : null}

          <div className="mb-1 flex items-center justify-between text-[13px] text-muted-50">
            <span>{L('الطلبات', 'Items')}</span>
            <span>{money(subtotal)}</span>
          </div>
          {mode === 'delivery' && (
            <div className="mb-1 flex items-center justify-between text-[13px] text-muted-50">
              <span>{L('التوصيل', 'Delivery')}{area && !location ? ' · ' + area.name : ''}</span>
              <span>{location ? L('من مكانك', 'from your pin') : area ? money(fee) : '—'}</span>
            </div>
          )}
          <div className="mb-2 flex items-center justify-between">
            <span className="text-sm text-muted-50">{t('total')}</span>
            <span className="font-display text-xl text-brand-strong">{money(total)}</span>
          </div>
          {belowMinimum && (
            <p className="mb-2 rounded-lg bg-gold-300/25 px-3 py-2 text-center text-[12px] font-bold text-ink">
              {L('أقل حد للطلب', 'Minimum order')} {money(minimum)}
            </p>
          )}
          <button
            type="button"
            onClick={handleConfirm}
            disabled={!canSubmit}
            className="w-full rounded-[16px] bg-brand py-3.5 text-center font-bold text-on-brand transition-colors hover:bg-brand-29 active:scale-[0.98] disabled:opacity-40"
          >
            {submitting ? t('submitting') : mode === 'delivery' ? L('أرسل الطلب', 'Send order') : t('submitOrder')}
          </button>
        </div>
      )}
    </div>
  )
}
