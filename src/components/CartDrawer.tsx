import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useShopIfReady, useShopPath } from '../context/ShopContext'
import { MapPin, Minus, Plus, Trash2, X } from 'lucide-react'
import { useCart } from '../context/CartContext'
import { createOrder, OrderError } from '../lib/orders'
import { distanceKm, DeliveryError, isEgyptianMobile, normalizeEgyptianMobile, placeDeliveryOrder, placePickupOrder, type DeliveryLocation, type PublicDelivery } from '../lib/delivery'
import { isSupabaseConfigured } from '../lib/supabase'
import { rememberCustomerOrder } from '../lib/customerOrderStorage'
import { clearDeliveryDraft, readDeliveryDraft, writeDeliveryDraft } from '../lib/deliveryDraft'
import TurnstileWidget from './TurnstileWidget'
import { useLanguage } from '../lib/language'
import { sizeLabelAr } from '../lib/sizes'
import { deliverySlots, nextDeliveryOpening } from '../lib/deliveryHours'
import { reserveWallet, savedWalletToken, saveWalletToken } from '../lib/wallet'
import { getActiveShopId } from '../lib/shop'
import { useOnline } from '../hooks/useOnline'

// The map is the heaviest thing a customer page can carry, and most guests never open
// it: a delivery order by area needs no map at all. It is fetched the moment the guest
// reaches for the pin, so the menu's first open does not pay for it.
const DeliveryMapPicker = lazy(() => import('./DeliveryMapPicker'))
import type { TableSession } from '../lib/tables'

interface CartDrawerProps {
  onClose: () => void
  /** The visit the guest opened by scanning their table. Null on the plain link,
   *  where the cart still builds but a table order cannot be sent. */
  tableSession: TableSession | null
  /** The shop's delivery settings, when it delivers at all. Null hides delivery
   *  completely, so a shop that does not deliver looks exactly as it did. */
  delivery: PublicDelivery | null
  /** True when this menu was reached from a table's own code, open or closed. */
  tableMenu: boolean
}

/** What the order page can draw straight from the write's own answer. */
export interface OrderSummary {
  display_code: string
  total_amount: number
  created_at: string
  channel: 'table' | 'pickup' | 'delivery'
}

function summaryOf(order: { display_code: string; total_amount: number; created_at: string }, channel: OrderSummary['channel']): OrderSummary {
  return { display_code: order.display_code, total_amount: order.total_amount, created_at: order.created_at, channel }
}

export default function CartDrawer({ onClose, tableSession, delivery, tableMenu }: CartDrawerProps) {
  const { lines, subtotal, incrementLine, decrementLine, removeLine, clearCart, availableAddons, catalogNames, sizeLabelsEn } = useCart()
  const [payment, setPayment] = useState<'cash' | 'wallet'>('cash')
  const holdToken = useRef<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  // The quick check the platform can switch on for delivery orders. Empty site key
  // means it is off and the form looks and behaves exactly as it did.
  const captchaSiteKey = delivery?.turnstile_site_key ?? ''
  const [captchaToken, setCaptchaToken] = useState<string | null>(null)
  const [captchaNonce, setCaptchaNonce] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const submitLock = useRef(false)
  const navigate = useNavigate()
  const p = useShopPath()
  const shopPhone = useShopIfReady()?.phone?.replace(/[^\d+]/g, '') ?? ''
  const canCallShop = /^\+?\d{7,15}$/.test(shopPhone)
  const { t, tf, money, lang, pick } = useLanguage()
  // A phone with no connection can still pick and change the cart; it cannot send it.
  const online = useOnline()

  // The two entry points never mix. A menu opened from a table's code is that
  // table's dine-in cart and offers nothing else; delivery lives on the plain shop
  // link, which has no table. There is no switch between them, so a stale table
  // session can never decide the channel behind the guest's back.
  const delivering = Boolean(delivery?.enabled)
  const mode: 'table' | 'delivery' = tableSession || !delivering ? 'table' : 'delivery'

  // What this phone already knows about the guest, read once before the first paint so
  // the form opens filled instead of filling itself in after he looks at it.
  const savedDraft = useRef(readDeliveryDraft())
  const [name, setName] = useState(savedDraft.current?.name ?? '')
  const [phone, setPhone] = useState(savedDraft.current?.phone ?? '')
  const [phoneTouched, setPhoneTouched] = useState(false)
  const [address, setAddress] = useState(savedDraft.current?.address ?? '')
  const areaSelect = useRef<HTMLSelectElement>(null)
  const [focusArea, setFocusArea] = useState(false)
  const [areaId, setAreaId] = useState(() => {
    const saved = savedDraft.current?.areaId
    const areas = delivery?.areas ?? []
    return saved && areas.some((item) => item.id === saved) ? saved : areas[0]?.id ?? ''
  })
  const [location, setLocation] = useState<DeliveryLocation | null>(savedDraft.current?.location ?? null)
  const [locating, setLocating] = useState(false)
  // A point counts only after the guest confirms it: a thumb scrolling the sheet
  // used to be able to move the map and change the address under them. A point that
  // was confirmed on a previous visit is still his confirmed point.
  const [placeConfirmed, setPlaceConfirmed] = useState(Boolean(savedDraft.current?.location))
  const [locError, setLocError] = useState<string | null>(null)
  // Delivery or collect: the same cart, the same items, one decision by the guest.
  // A pickup order has no address, no fee and no delivery minimum.
  const [collect, setCollect] = useState(false)
  const [when, setWhen] = useState<'asap' | 'later'>('asap')
  const [slot, setSlot] = useState('')
  useEffect(() => {
    if (focusArea && !location && !collect && areaSelect.current) {
      areaSelect.current.focus()
      setFocusArea(false)
    }
  }, [focusArea, location, collect])

  function chooseAreaInstead() {
    setLocation(null)
    setPlaceConfirmed(false)
    setLocError(null)
    setFocusArea(true)
  }

  const hasSavedDetails = Boolean(name || phone || address || location)
  function clearSavedDetails() {
    clearDeliveryDraft()
    setName('')
    setPhone('')
    setPhoneTouched(false)
    setAddress('')
    setAreaId(delivery?.areas?.[0]?.id ?? '')
    setLocation(null)
    setPlaceConfirmed(false)
    setLocError(null)
  }

  const L = (ar: string, en: string) => (lang === 'en' ? en : ar)
  const areas = delivery?.areas ?? []
  // The shop's own point is the centre of the map, and its bands are the rings the
  // guest sees, so a point on the map reads as a band before the order is sent.
  const shopPoint = delivery && delivery.latitude != null && delivery.longitude != null
    ? { lat: Number(delivery.latitude), lng: Number(delivery.longitude) }
    : null
  // Only times inside the shop's own hours are offered, so a closed shop never
  // shows a bookable slot. The server judges the moment again before it saves.
  const slots = deliverySlots(delivery?.hours)
  const chosenSlot = slot || slots[0]?.value || ''
  const mapBands = areas
    .filter((item) => Number(item.radius_km ?? 0) > 0)
    .map((item) => ({ km: Number(item.radius_km), fee: Number(item.fee ?? 0), name: item.name }))
  // The server prices a shared pin from the shop's own point. The cart has to show
  // that same band and fee before the guest sends, not a guessed one, or the total
  // on screen and the total charged disagree.
  const pinKm = location && delivery?.latitude != null && delivery?.longitude != null
    ? distanceKm({ lat: delivery.latitude, lng: delivery.longitude }, location)
    : null
  const pinBand = pinKm == null ? null : [...areas]
    .filter((item) => Number(item.radius_km ?? 0) > 0)
    .sort((a, b) => Number(a.radius_km) - Number(b.radius_km))
    .find((item) => pinKm <= Number(item.radius_km)) ?? null
  const outsideRange = mode === 'delivery' && !collect && pinKm != null && !pinBand
  // Keep typed details, but never persist a draft pin that has not been confirmed in range.
  useEffect(() => {
    if (mode !== 'delivery') return
    writeDeliveryDraft({ name, phone, address, areaId, location: placeConfirmed && pinBand ? location : null })
  }, [mode, name, phone, address, areaId, location, placeConfirmed, pinBand])

  // A pin is priced from the distance it proves. With no pin nothing proves where
  // the guest is, so the order carries the highest band the shop has: the same rule
  // the database applies, and the shop sets the right band on the confirm call.
  const highestFee = areas.reduce((top, item) => Math.max(top, Number(item.fee ?? 0)), 0)
  const fee = mode === 'delivery' && !collect ? (location ? Number(pinBand?.fee ?? 0) : highestFee) : 0
  const minimum = Number(delivery?.minimum ?? 0)
  const total = subtotal + fee
  // The database weighs the items alone against the minimum, so the page does too.
  const belowMinimum = mode === 'delivery' && !collect && subtotal < minimum
  const phoneOk = isEgyptianMobile(phone)
  const openNow = delivery?.today?.open_now !== false
  // A shut line says when it opens, the same reading the menu button uses.
  const nextOpening = openNow || !delivery ? null : nextDeliveryOpening(delivery.hours)
  const cashOk = delivery?.payment_cash !== false
  // Guest transfers stay paused until there is a verified refund process for rejected orders.
  const walletConfigured = delivery?.payment_vodafone === true
  const savedWallet = savedWalletToken(getActiveShopId())
  const deliveryOrder = mode === 'delivery' && !collect
  const feePending = deliveryOrder && (location
    ? !shopPoint || !placeConfirmed || !pinBand
    : !areas.some((item) => item.id === areaId))
  const feeEstimated = deliveryOrder && !location && !feePending
  const totalPendingReason = outsideRange
    ? L('العنوان بره نطاق التوصيل', 'Address is outside the delivery range')
    : belowMinimum
      ? L('الطلب أقل من الحد الأدنى', 'Order is below the minimum')
      : feePending
        ? location
          ? L('أكّد نقطة جوه نطاق التوصيل', 'Confirm a pin within the delivery area')
          : L('اختار منطقة التوصيل', 'Choose your delivery area')
        : null

  // What the shop offers, before anything about this particular order is known.
  const walletOffered = cashOk && canCallShop && delivery?.wallet_reservations === true
  // What this order may use. A wallet transfer is offered only when the order can
  // actually go through: below the minimum, outside coverage, a missing fee, a shut
  // line or no connection all mean the platform already knows it would refuse. Offering
  // a payment method that ends in a refusal is the thing this flow exists to prevent.
  const orderBlocked =
    !online ||
    !isSupabaseConfigured ||
    outsideRange ||
    belowMinimum ||
    Boolean(totalPendingReason) ||
    feePending ||
    !cashOk ||
    (mode === 'delivery' && !(openNow || (when === 'later' && Boolean(chosenSlot)))) ||
    (mode === 'table' && !tableSession)
  const walletReady =
    walletOffered &&
    !orderBlocked &&
    (collect || Boolean(location && placeConfirmed && pinBand))
  const usingWallet = walletReady && payment === 'wallet'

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
        setPlaceConfirmed(false)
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
    if (submitLock.current || (payment === 'wallet' && !walletReady)) return
    setError(null)

    if (mode === 'delivery' && collect) {
      if (name.trim().length < 2) return setError(L('اكتب اسمك', 'Enter your name'))
      if (!phoneOk) {
        setPhoneTouched(true)
        return setError(L('راجع رقم الموبايل', 'Check the phone number'))
      }
      if (!cashOk) return setError(L('الدفع كاش مش متاح', 'Cash is not available'))
      if (when === 'later' && !chosenSlot) return setError(L('اختار وقت للطلب', 'Pick a time for the order'))
    } else if (mode === 'delivery') {
      if (name.trim().length < 2) return setError(L('اكتب اسمك', 'Enter your name'))
      if (!phoneOk) {
        setPhoneTouched(true)
        return setError(L('راجع رقم الموبايل', 'Check the phone number'))
      }
      if (address.trim().length < 5) return setError(L('اكتب العنوان بالتفصيل', 'Enter the full address'))
      if (!areaId && !location) return setError(L('اختار المنطقة أو ابعت مكانك', 'Choose your area or share your pin'))
      if (location && !placeConfirmed) return setError(L('أكّد المكان على الخريطة الأول', 'Confirm your point on the map first'))
      if (outsideRange) return setError(L('العنوان ده بره نطاق التوصيل', 'This address is outside the delivery range'))
      if (feePending) return setError(L('أكّد مكان التوصيل الأول', 'Confirm the delivery location first'))
      if (belowMinimum) return setError(L('الطلب أقل من الحد الأدنى للتوصيل', 'Order is below the delivery minimum'))
      if (!cashOk) return setError(L('الدفع كاش مش متاح', 'Cash is not available'))
      if (when === 'later' && !chosenSlot) return setError(L('اختار وقت للطلب', 'Pick a time for the order'))
      if (captchaSiteKey && !captchaToken) return setError(L('التحقق لسه ما خلصش. لو المربع مش ظاهر، دوس «جرّب التحقق تاني» اللي تحت المربع.', 'The check has not finished. If the box is not showing, tap "Try the check again" under it.'))
    }

    if (usingWallet && ((!collect && (!location || !placeConfirmed || !pinBand)) || (captchaSiteKey && !captchaToken))) {
      return setError(L('أكّد مكانك وخلّص التحقق قبل حجز الدفع', 'Confirm your location and finish the check before booking payment'))
    }
    submitLock.current = true
    setSubmitting(true)
    try {
      if (mode === 'delivery' && usingWallet) {
        const shop = getActiveShopId()
        const token = holdToken.current ?? (holdToken.current = crypto.randomUUID())
        // Save the recovery token before the request in case the response is lost.
        saveWalletToken(shop, token, new Date(Date.now() + 30 * 86400000).toISOString())
        const reservation = await reserveWallet({ shop, token, lines, name, phone, address, area: areaId,
          location: collect ? null : location, channel: collect ? 'pickup' : 'delivery',
          requested: when === 'later' ? chosenSlot : null, captcha: captchaToken })
        saveWalletToken(shop, token, reservation.recover_by, reservation.code)
        clearCart()
        onClose()
        navigate(`${p('wallet-payment')}#${token}`)
        return
      }
      if (mode === 'delivery' && collect) {
        const order = await placePickupOrder({
          lines,
          name,
          phone: normalizeEgyptianMobile(phone),
          payment: 'cash',
          requestedFor: when === 'later' ? chosenSlot : null,
        })
        rememberCustomerOrder(order)
        clearCart()
        onClose()
        // The tracking page is handed what the write itself answered, so it paints the
        // moment the order exists instead of waiting for a second read of the same row.
        navigate(p('order'), { state: { token: order.public_token, summary: summaryOf(order, 'pickup') } })
        return
      }
      if (mode === 'delivery') {
        const order = await placeDeliveryOrder({
          lines,
          name,
          phone: normalizeEgyptianMobile(phone),
          address,
          areaId,
          payment: 'cash',
          location,
          requestedFor: when === 'later' ? chosenSlot : null,
          captchaToken: captchaSiteKey ? captchaToken : null,
        })
        rememberCustomerOrder(order)
        clearCart()
        onClose()
        navigate(p('order'), { state: { token: order.public_token, summary: summaryOf(order, 'delivery') } })
        return
      }
      const order = await createOrder(lines, tableSession?.session_id ?? null)
      // Persist only the unguessable recovery token and minimal display metadata.
      rememberCustomerOrder(order)
      clearCart()
      onClose()
      navigate(p('order'), { state: { token: order.public_token, summary: summaryOf(order, 'table') } })
    } catch (err) {
      // A captcha answer is spent by one attempt: a refusal has to come with a fresh one.
      if (captchaSiteKey) setCaptchaNonce((nonce) => nonce + 1)
      if (err instanceof DeliveryError) setError(err.userMessage)
      else if (err instanceof OrderError && err.code === 'table-closed') setError(t('tableClosedError'))
      else if (err instanceof OrderError && err.code === 'table-required') setError(t('tableRequiredError'))
      else setError(err instanceof OrderError ? err.userMessage : t('unexpectedError'))
    } finally {
      setSubmitting(false)
      submitLock.current = false
    }
  }

  useEffect(() => {
    if (payment === 'wallet' && !walletReady) setPayment('cash')
  }, [payment, walletReady])

  const canSubmit =
    !submitting &&
    online &&
    !outsideRange &&
    !belowMinimum &&
    isSupabaseConfigured &&
    // A time the guest picked inside the shop's own hours is bookable even while the
    // shop is still closed: that is what scheduling is for.
    (mode === 'delivery'
      ? (openNow || (when === 'later' && Boolean(chosenSlot)))
        && !feePending
        && cashOk
        && (payment !== 'wallet' || (walletReady && (collect || Boolean(location && placeConfirmed && pinBand))))
      : Boolean(tableSession)) &&
    (!captchaSiteKey || Boolean(captchaToken))

  return (
    <div role="dialog" aria-modal="true" aria-label={t('cartReview')} className="fixed inset-0 z-40 flex flex-col justify-end bg-ink/45 sm:items-center sm:justify-center sm:p-6">
      {/* The sheet takes most of the phone's height: the order, the address, the map, the
          payment and the time are a long form, and a band of it behind a scroll was too
          tight to move in. The total and the send button stay pinned to the bottom, so
          what is being paid and how to send it are always in view. */}
      <div className={`flex w-full flex-col rounded-t-[26px] bg-paper pb-[env(safe-area-inset-bottom)] shadow-2xl sm:h-auto sm:max-h-[88dvh] sm:max-w-md sm:rounded-[26px] sm:pb-0 ${mode === 'delivery' && collect ? 'max-h-[93dvh]' : 'h-[93dvh]'}`}>
      <div className="flex items-center justify-between border-b border-line px-4 py-3">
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
              const sizeText = lang === 'en' ? (sizeLabelsEn[line.sizeLabel] ?? line.sizeLabel) : sizeLabelAr(line.sizeLabel)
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
                    {sizeText}
                    {/* the line total already sits at the end of the row; repeating the base
                        price here printed the same number twice on every plain item */}
                    {line.addons.length > 0 && <> · {t('basePrice')} {money(line.unitPrice)}</>}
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
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setCollect(false)}
                aria-pressed={!collect}
                className={'min-h-11 rounded-xl border px-2 text-[12.5px] font-bold ' + (!collect ? 'border-brand bg-brand text-on-brand' : 'border-line bg-white text-muted')}
              >
                {L('توصيل', 'Delivery')}
              </button>
              <button
                type="button"
                onClick={() => setCollect(true)}
                aria-pressed={collect}
                className={'min-h-11 rounded-xl border px-2 text-[12.5px] font-bold ' + (collect ? 'border-brand bg-brand text-on-brand' : 'border-line bg-white text-muted')}
              >
                {L('استلام من المحل', 'Collect from the shop')}
              </button>
            </div>
            {collect && (
              <p className="rounded-xl bg-brand-94 px-3 py-2 text-[11.5px] font-bold leading-relaxed text-brand-strong">
                {L('طلبك هيتحضر وتستلمه من المحل — من غير رسوم توصيل.', 'We prepare it and you collect it — no delivery fee.')}
              </p>
            )}
            {hasSavedDetails && !collect && (
              <div className="flex items-center justify-between gap-2 rounded-xl bg-paper-97 px-2.5 py-1.5">
                <span className="text-[11px] font-bold text-muted-55">
                  {L('بياناتك محفوظة على الجهاز ده', 'Your details are saved on this device')}
                </span>
                <button
                  type="button"
                  onClick={clearSavedDetails}
                  className="shrink-0 rounded-full border border-line bg-white px-2.5 py-1 text-[10.5px] font-bold text-muted"
                >
                  {L('مسح البيانات', 'Clear details')}
                </button>
              </div>
            )}
            {!openNow && (
              <p role="status" className="rounded-xl bg-amber-100 px-3 py-2 text-[12px] font-bold text-amber-900">
                {L(
                  nextOpening
                    ? nextOpening.inDays > 0
                      ? `التوصيل مقفول دلوقتي، بيفتح بكرة ${nextOpening.label.ar}.`
                      : `التوصيل مقفول دلوقتي، بيفتح ${nextOpening.label.ar}.`
                    : 'التوصيل مقفول دلوقتي، جرّب في مواعيد العمل.',
                  nextOpening
                    ? nextOpening.inDays > 0
                      ? `Delivery is closed right now. It opens tomorrow at ${nextOpening.label.en}.`
                      : `Delivery is closed right now. It opens at ${nextOpening.label.en}.`
                    : 'Delivery is closed right now. Try again during opening hours.',
                )}
              </p>
            )}
            <p className="text-[11px] leading-5 text-muted-55">
              {L(
                'بنطلب الاسم والموبايل والعنوان عشان المحل ينفذ الطلب. تفاصيل الخصوصية في ',
                'We ask for your name, phone and address so the shop can fulfil the order. Privacy details in ',
              )}
              <Link to="/privacy" className="font-bold text-brand-strong underline underline-offset-2">
                {L('سياسة الخصوصية', 'the privacy policy')}
              </Link>
            </p>

            <label className="flex flex-col gap-1">
              <span className="text-[11px] font-bold text-muted-55">{L('الاسم', 'Name')}</span>
              <input value={name} onChange={(event) => setName(event.target.value)} autoComplete="name" className="h-11 rounded-xl border border-line bg-white px-3 text-base font-bold text-ink outline-none focus:border-brand" />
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
                className={'h-11 rounded-xl border bg-white px-3 text-base font-bold text-ink outline-none ' + (phoneTouched && !phoneOk ? 'border-clay-500 focus:border-clay-500' : 'border-line focus:border-brand')}
              />
              {phoneTouched && !phoneOk && (
                <span role="alert" className="text-[11.5px] font-bold leading-5 text-clay-500">
                  {L('رقم الموبايل مش مظبوط — 11 رقم يبدأ بـ 010 أو 011 أو 012 أو 015', 'Enter a valid Egyptian mobile: 11 digits starting 010, 011, 012 or 015')}
                </span>
              )}
            </label>
            {!collect && (
              <label className="flex flex-col gap-1">
                <span className="text-[11px] font-bold text-muted-55">{L('العنوان بالتفصيل', 'Full address')}</span>
                <textarea value={address} onChange={(event) => setAddress(event.target.value)} rows={2} className="rounded-xl border border-line bg-white px-3 py-2 text-base font-bold text-ink outline-none focus:border-brand" />
              </label>
            )}

            {/* The map is how a guest says where the order goes: tap it, drag the
                pin, and the fee follows. The device location only centres the map on
                them, and the written address stays required beside it. */}
            {!collect && (
            <div className="flex flex-col gap-1.5 rounded-xl bg-paper-97 p-2">
              <div className="flex items-center justify-between gap-2">
                <span className="min-w-0 text-[11.5px] font-bold leading-5 text-muted">
                  {location
                    ? L('اللوكيشن اتسجل مع الطلب', 'Your pin is attached')
                    : L('دوس على الخريطة عند مكانك', 'Tap the map where you are')}
                </span>
                <button
                  type="button"
                  onClick={shareLocation}
                  disabled={locating}
                  className="inline-flex shrink-0 items-center gap-1 rounded-full bg-brand px-3 py-1.5 text-[11px] font-bold text-on-brand disabled:opacity-50"
                >
                  <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
                  {locating ? L('بيجيب...', 'Locating...') : L('مكاني دلوقتي', 'My location')}
                </button>
              </div>
              {shopPoint ? (
                <Suspense fallback={<div className="h-[150px] rounded-lg bg-white" aria-hidden="true" />}>
                <DeliveryMapPicker
                  shop={shopPoint}
                  bands={mapBands}
                  value={location}
                  // Saved points belong to this shop, on this device only.
                  rememberKey={`jm.deliveryPoints.${window.location.pathname}`}
                  priceFor={(point) => {
                    const km = distanceKm(shopPoint, point)
                    const band = [...areas]
                      .filter((item) => Number(item.radius_km ?? 0) > 0)
                      .sort((a, b) => Number(a.radius_km) - Number(b.radius_km))
                      .find((item) => km <= Number(item.radius_km))
                    return band ? { km, fee: Number(band.fee ?? 0) } : null
                  }}
                  locked={placeConfirmed && Boolean(pinBand)}
                  onConfirm={() => { if (pinBand) setPlaceConfirmed(true) }}
                  onReset={chooseAreaInstead}
                  onUnlock={() => setPlaceConfirmed(false)}
                  onPick={(point) => {
                    setLocation(point)
                    setPlaceConfirmed(false)
                    setLocError(null)
                  }}
                />
                </Suspense>
              ) : (
                <p className="rounded-lg bg-white px-2 py-2 text-[11.5px] font-bold text-muted">
                  {L('المحل مش حاطط مكانه، اختار المنطقة تحت', 'The shop has no map point yet. Pick your area below.')}
                </p>
              )}
              {location && !shopPoint && (
                <button type="button" onClick={chooseAreaInstead} className="self-start rounded-lg border border-line px-3 py-1.5 text-xs font-bold text-brand-strong">
                  {L('امسح الدبوس واختار المنطقة', 'Clear the pin and choose an area')}
                </button>
              )}
              {locError && <p className="text-[11px] font-bold text-clay-500">{locError}</p>}
            </div>

            )}
            {!collect && !location && (
              <label className="flex flex-col gap-1">
                <span className="text-[11px] font-bold text-muted-55">{L('المنطقة', 'Area')}</span>
                <select
                  ref={areaSelect}
                  value={areaId}
                  onChange={(event) => setAreaId(event.target.value)}
                  className="h-11 rounded-xl border border-line bg-white px-2 text-base font-bold text-ink outline-none focus:border-brand"
                >
                  <option value="">{L('اختار المنطقة', 'Choose your area')}</option>
                  {areas.map((item) => (
                    <option key={item.id} value={item.id}>{item.name}</option>
                  ))}
                </select>
                <span className="text-[11px] font-bold text-muted-55">
                  {L(
                    'من غير لوكيشن بنحسب أعلى فئة توصيل، والمحل بيظبط الأجرة معاك في التليفون',
                    'Without your pin the highest band is charged, and the shop sets the real fee on the call',
                  )}
                </span>
              </label>
            )}

            <div className="flex flex-col gap-1">
              <span className="text-[11px] font-bold text-muted-55">{L('طريقة الدفع', 'Payment')}</span>
              {cashOk && (
                <button type="button" aria-pressed={payment === 'cash'} onClick={() => setPayment('cash')}
                  className="rounded-xl border border-brand bg-brand-94 px-3 py-2 text-[12.5px] font-bold text-brand-strong">
                  {L('كاش عند الاستلام', 'Cash on receipt')}
                </button>
              )}
              {walletReady && <>
                <button type="button" aria-pressed={payment === 'wallet'} onClick={() => setPayment('wallet')}
                  className="rounded-xl border border-line bg-white px-3 py-2 text-[12.5px] font-bold text-brand-strong">
                  {L('فودافون كاش', 'Vodafone Cash')}
                </button>
                {usingWallet && <p className="text-xs text-muted">{L('احجز الطلب الأول. ما تحوّلش قبل ما يظهر المبلغ المؤكد ورقم التحويل.', 'Reserve your order first. Do not transfer before you see the confirmed amount and recipient.')}
                  {!collect && !pinBand && ` ${L('الدفع بالمحفظة محتاج نقطة مؤكدة جوه النطاق.', 'Wallet payment needs a confirmed pin in the delivery area.')}`}
                </p>}
              </>}
              {walletConfigured && !walletOffered && <p className="text-xs text-muted">
                {L('فودافون كاش مش متاح للطلبات دلوقتي. ما تحوّلش فلوس.', 'Vodafone Cash is unavailable right now. Do not send a transfer.')}
                {' '}{canCallShop && <a href={`tel:${shopPhone}`} className="underline">{L('لو حوّلت بالفعل، اتصل بالمحل.', 'Already sent a transfer? Call the shop.')}</a>}
              </p>}
              {savedWallet && <button type="button" className="text-start text-sm font-bold text-brand-strong underline" onClick={() => { onClose(); navigate(`${p('wallet-payment')}#${savedWallet}`) }}>
                {L('افتح حجز فودافون كاش السابق', 'Open the previous wallet reservation')}
              </button>}
              {!cashOk && (
                <p role="status" className="rounded-lg bg-gold-300/25 px-3 py-2 text-[12px] font-bold text-ink">
                  {L('المحل مش بياخد طلبات أونلاين دلوقتي.', 'The shop is not taking online orders right now.')}
                  {' '}
                  {canCallShop && (
                    <a href={`tel:${shopPhone}`} className="underline underline-offset-2">
                      {L('اتصل بالمحل', 'Call the shop')}
                    </a>
                  )}
                </p>
              )}
            </div>

            <div className="flex flex-col gap-1">
              <span className="text-[11px] font-bold text-muted-55">{L('وقت الطلب', 'When')}</span>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setWhen('asap')}
                  aria-pressed={when === 'asap'}
                  className={'min-h-11 rounded-xl border px-2 text-[12.5px] font-bold ' + (when === 'asap' ? 'border-brand bg-brand text-on-brand' : 'border-line bg-white text-muted')}
                >
                  {L('في أقرب وقت', 'As soon as possible')}
                </button>
                <button
                  type="button"
                  onClick={() => setWhen('later')}
                  aria-pressed={when === 'later'}
                  disabled={slots.length === 0}
                  className={'min-h-11 rounded-xl border px-2 text-[12.5px] font-bold disabled:opacity-40 ' + (when === 'later' ? 'border-brand bg-brand text-on-brand' : 'border-line bg-white text-muted')}
                >
                  {L('وقت أحدده', 'Pick a time')}
                </button>
              </div>
              {when === 'later' && slots.length > 0 && (
                <div
                  role="listbox"
                  aria-label={L('وقت الطلب', 'Order time')}
                  className="-mx-1 flex snap-x gap-1.5 overflow-x-auto px-1 pb-1"
                >
                  {slots.map((option) => {
                    const on = option.value === chosenSlot
                    return (
                      <button
                        key={option.value}
                        type="button"
                        role="option"
                        aria-selected={on}
                        onClick={() => setSlot(option.value)}
                        className={
                          'min-h-11 shrink-0 snap-start rounded-xl border px-3 text-[12.5px] font-bold ' +
                          (on ? 'border-brand bg-brand text-on-brand' : 'border-line bg-white text-muted')
                        }
                      >
                        {option.label[lang === 'en' ? 'en' : 'ar']}
                      </button>
                    )
                  })}
                </div>
              )}
              {when === 'later' && !openNow && chosenSlot && (
                <span className="text-[11px] font-bold text-muted-55">
                  {L(
                    'التوصيل لسه مفتحش، بس طلبك هيتحضر في الميعاد اللي اخترته.',
                    'Delivery has not opened yet, but your order will be made for the time you picked.',
                  )}
                </span>
              )}
              {when === 'later' && slots.length === 0 && (
                <span className="text-[11px] font-bold text-muted-55">{L('مفيش مواعيد متاحة دلوقتي', 'No times available right now')}</span>
              )}
            </div>

            {!collect && delivery?.estimate && (() => {
              // The estimate is a sentence the shop wrote in Arabic. English gets the
              // numbers out of it rather than an Arabic sentence in a Latin page.
              if (lang !== 'en') return <p className="text-[11.5px] font-bold text-muted">{L('وقت التوصيل التقريبي', 'Estimated delivery')}: {delivery.estimate}</p>
              const numbers = delivery.estimate.match(/\d+/g) ?? []
              if (!numbers.length) return null
              const span = numbers.length > 1 ? `${numbers[0]}–${numbers[1]}` : numbers[0]
              return <p className="text-[11.5px] font-bold text-muted">Estimated delivery: {span} min</p>
            })()}
          </div>
        )}
      </div>

      {lines.length > 0 && (
        <div className="border-t border-line bg-white px-3 py-2">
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


          {mode === 'table' ? (
            tableSession ? (
              <p className="mb-2 text-center text-[12.5px] font-bold text-brand-strong">
                {tf('tableChip', { n: String(tableSession.table_number) })}
              </p>
            ) : tableMenu ? (
              <p className="mb-2 rounded-lg bg-gold-300/25 px-3 py-2 text-center text-[12.5px] font-bold text-ink">
                {L('الطاولة مش مفتوحة لسه · كلّم الكاشير يفتحها', 'This table is not open yet. Ask the cashier to open it.')}
              </p>
            ) : (
              <p className="mb-2 rounded-lg bg-gold-300/25 px-3 py-2 text-center text-[12.5px] font-bold text-ink">
                {t('orderNeedsTable')}
              </p>
            )
          ) : null}

          {/* One compact block: what is being paid, then the total and the send button on
              the same line, so the footer does not take the height the form needs. */}
          <div className="mb-1.5 flex flex-wrap items-baseline justify-between gap-x-2 text-[12px] leading-5 text-muted-50">
            <span className="min-w-0">
              {L('الطلبات', 'Items')} {money(subtotal)}
              {mode === 'delivery' && (
                <>
                  <span aria-hidden="true"> · </span>
                  {collect ? L('استلام من المحل', 'Collect from the shop') : L('التوصيل', 'Delivery')}
                  {!collect && location && pinBand ? ' · ' + pinBand.name : ''}
                  {!collect && (
                    <>
                      {' '}
                      {outsideRange ? L('بره النطاق', 'Out of range') : feePending ? L('لسه متحددش', 'Not set yet') : money(fee)}
                    </>
                  )}
                </>
              )}
            </span>
          </div>
          {feeEstimated && !belowMinimum && (
            <p className="mb-2 text-[11px] leading-5 text-muted">
              {L('من غير نقطة مؤكدة، حسبنا أعلى أجرة. المحل هيأكد الأجرة معاك.', 'Without a confirmed pin, this uses the highest fee. The shop will confirm the fee with you.')}
            </p>
          )}
          {belowMinimum && (
            <p className="mb-2 rounded-lg bg-gold-300/25 px-3 py-2 text-center text-[12px] font-bold text-ink">
              {L('أقل حد للطلب', 'Minimum order')} {money(minimum)}{' '}
              {L('بدون التوصيل', 'without delivery')} · {L('فاضل', 'add')} {money(minimum - subtotal)}
            </p>
          )}
          {/* Nothing can leave the phone with no connection, and the button must not
              look like it did. The picks stay where they are for the moment it returns. */}
          {!online && (
            <p role="status" className="mb-2 rounded-lg bg-amber-100 px-3 py-2 text-center text-[12px] font-bold leading-5 text-amber-900">
              {L(
                'مفيش نت: الأوردر مش هينفع يتبعت دلوقتي. اختياراتك محفوظة على تليفونك وهتلاقيها لما الشبكة ترجع.',
                'No connection: the order cannot be sent now. Your picks are saved on your phone and will be here when it is back.',
              )}
            </p>
          )}
          {captchaSiteKey && (
            <TurnstileWidget siteKey={captchaSiteKey} nonce={captchaNonce} size="compact" onToken={setCaptchaToken} />
          )}
          <div className="flex items-center gap-2">
            <div className="min-w-0 shrink-0 text-end">
              <span className="block text-[10px] font-bold leading-3 text-muted-50">{feeEstimated && !totalPendingReason ? L('الإجمالي التقديري', 'Estimated total') : t('total')}</span>
              {totalPendingReason
                ? <span role="status" className="block max-w-[11rem] text-end text-[11px] font-bold leading-4 text-muted">{totalPendingReason}</span>
                : <span className="whitespace-nowrap font-display text-lg leading-6 text-brand-strong">{money(total)}</span>}
            </div>
            <button
              type="button"
              onClick={handleConfirm}
              disabled={!canSubmit}
              className="min-w-0 flex-1 rounded-xl bg-brand py-3 text-center text-[13.5px] font-bold text-on-brand transition-colors hover:bg-brand-29 active:scale-[0.98] disabled:opacity-40"
            >
              {submitting ? t('submitting') : usingWallet ? L('احجز الطلب قبل الدفع', 'Reserve before paying') : mode === 'delivery' ? L('أرسل الطلب', 'Send order') : t('submitOrder')}
            </button>
          </div>
        </div>
      )}
      </div>
    </div>
  )
}
