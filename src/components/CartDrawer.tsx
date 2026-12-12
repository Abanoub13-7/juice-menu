import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useShopPath } from '../context/ShopContext'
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
import { proofFileProblem, uploadOrderProof } from '../lib/orderProof'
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

export default function CartDrawer({ onClose, tableSession, delivery, tableMenu }: CartDrawerProps) {
  const { lines, subtotal, incrementLine, decrementLine, removeLine, clearCart, availableAddons, catalogNames, sizeLabelsEn } = useCart()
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
  const [areaId, setAreaId] = useState(() => {
    const saved = savedDraft.current?.areaId
    const areas = delivery?.areas ?? []
    return saved && areas.some((item) => item.id === saved) ? saved : areas[0]?.id ?? ''
  })
  const [payment, setPayment] = useState<'cash' | 'vodafone_cash'>(delivery?.payment_cash === false ? 'vodafone_cash' : 'cash')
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
  // The picture of a wallet transfer. A Vodafone Cash order is money already sent, so
  // the order carries the proof of it; the file is uploaded the moment it is picked, so
  // sending the order never waits on an upload, and the database refuses the order
  // without the path this leaves behind.
  const [proofPath, setProofPath] = useState<string | null>(null)
  const [proofPreview, setProofPreview] = useState<string | null>(null)
  const [proofBusy, setProofBusy] = useState(false)
  const [proofError, setProofError] = useState<string | null>(null)

  // Written on every keystroke, not on submit: leaving the form half done has to keep it.
  useEffect(() => {
    if (mode !== 'delivery') return
    writeDeliveryDraft({ name, phone, address, areaId, location })
  }, [mode, name, phone, address, areaId, location])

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

  async function pickProof(file: File | null) {
    if (!file) return
    setProofError(null)
    const problem = proofFileProblem(file)
    if (problem) return setProofError(problem)
    setProofBusy(true)
    setProofPreview(URL.createObjectURL(file))
    try {
      setProofPath(await uploadOrderProof(getActiveShopId(), file))
    } catch {
      setProofPath(null)
      setProofError(L('الصورة مرفعتش، جرّب تاني', 'The picture did not upload. Try again.'))
    } finally {
      setProofBusy(false)
    }
  }

  async function handleConfirm() {
    if (submitLock.current) return
    setError(null)

    if (mode === 'delivery' && collect) {
      if (name.trim().length < 2) return setError(L('اكتب اسمك', 'Enter your name'))
      if (!phoneOk) {
        setPhoneTouched(true)
        return setError(L('راجع رقم الموبايل', 'Check the phone number'))
      }
      if (payment === 'vodafone_cash' && !vodafoneOk) return setError(L('فودافون كاش مش متاح', 'Vodafone Cash is not available'))
      if (payment === 'cash' && !cashOk) return setError(L('الدفع كاش مش متاح', 'Cash is not available'))
      if (payment === 'vodafone_cash' && !proofPath) return setError(L('صوّر تحويل فودافون كاش وابعته الأول', 'Send a picture of the Vodafone Cash transfer first'))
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
      if (belowMinimum) return setError(L('الطلب أقل من الحد الأدنى للتوصيل', 'Order is below the delivery minimum'))
      if (payment === 'vodafone_cash' && !vodafoneOk) return setError(L('فودافون كاش مش متاح', 'Vodafone Cash is not available'))
      if (payment === 'cash' && !cashOk) return setError(L('الدفع كاش مش متاح', 'Cash is not available'))
      if (payment === 'vodafone_cash' && !proofPath) return setError(L('صوّر تحويل فودافون كاش وابعته الأول', 'Send a picture of the Vodafone Cash transfer first'))
      if (when === 'later' && !chosenSlot) return setError(L('اختار وقت للطلب', 'Pick a time for the order'))
      if (captchaSiteKey && !captchaToken) return setError(L('التحقق لسه ما خلصش. لو المربع مش ظاهر، دوس «جرّب التحقق تاني» اللي تحت المربع.', 'The check has not finished. If the box is not showing, tap "Try the check again" under it.'))
    }

    submitLock.current = true
    setSubmitting(true)
    try {
      if (mode === 'delivery' && collect) {
        const order = await placePickupOrder({
          lines,
          name,
          phone: normalizeEgyptianMobile(phone),
          payment,
          requestedFor: when === 'later' ? chosenSlot : null,
          paymentProof: payment === 'vodafone_cash' ? proofPath : null,
        })
        rememberCustomerOrder(order)
        clearCart()
        onClose()
        navigate(p('order'), { state: { token: order.public_token } })
        return
      }
      if (mode === 'delivery') {
        const order = await placeDeliveryOrder({
          lines,
          name,
          phone: normalizeEgyptianMobile(phone),
          address,
          areaId,
          payment,
          location,
          requestedFor: when === 'later' ? chosenSlot : null,
          paymentProof: payment === 'vodafone_cash' ? proofPath : null,
          captchaToken: captchaSiteKey ? captchaToken : null,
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
        && (collect || !location || placeConfirmed)
        && (payment !== 'vodafone_cash' || Boolean(proofPath))
      : Boolean(tableSession)) &&
    (!captchaSiteKey || Boolean(captchaToken))

  return (
    <div role="dialog" aria-modal="true" aria-label={t('cartReview')} className="fixed inset-0 z-40 flex flex-col justify-end bg-ink/45 sm:items-center sm:justify-center sm:p-6">
      {/* The sheet takes most of the phone's height: the order, the address, the map, the
          payment and the time are a long form, and a band of it behind a scroll was too
          tight to move in. The total and the send button stay pinned to the bottom, so
          what is being paid and how to send it are always in view. */}
      <div className="flex h-[93dvh] w-full flex-col rounded-t-[26px] bg-paper pb-[env(safe-area-inset-bottom)] shadow-2xl sm:h-auto sm:max-h-[88dvh] sm:max-w-md sm:rounded-[26px] sm:pb-0">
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
                  locked={placeConfirmed}
                  onConfirm={() => setPlaceConfirmed(true)}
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
              {location && (outsideRange ? (
                <p className="rounded-lg bg-clay-500/15 px-2 py-1.5 text-[11.5px] font-bold text-clay-500">
                  {L('النقطة دي بره نطاق التوصيل، حرّك الدبوس أو كلّم المحل', 'This point is outside the delivery range. Move the pin or call the shop.')}
                </p>
              ) : (
                <div className="flex items-center justify-between gap-2 rounded-lg bg-brand-94 px-2 py-1.5">
                  <span className="text-[11.5px] font-bold text-brand-strong">
                    {pinKm != null ? `${pinKm.toFixed(1)} ${L('كم', 'km')} · ${money(fee)}` : L('الأجرة بتتحدد من النقطة', 'The fee comes from the point')}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setLocation(null)
                      setPlaceConfirmed(false)
                    }}
                    className="shrink-0 rounded-full border border-brand-strong/30 px-2 py-1 text-[10.5px] font-bold text-brand-strong"
                  >
                    {L('إزالة', 'Remove')}
                  </button>
                </div>
              ))}
              {locError && <p className="text-[11px] font-bold text-clay-500">{locError}</p>}
            </div>

            )}
            {!collect && !location && (
              <label className="flex flex-col gap-1">
                <span className="text-[11px] font-bold text-muted-55">{L('المنطقة', 'Area')}</span>
                <select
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
              {payment === 'vodafone_cash' && (
                <div className="mt-1 rounded-xl border border-dashed border-line bg-paper-97 p-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="min-w-0 text-[11.5px] font-bold leading-5 text-muted">
                      {proofPath
                        ? L('صورة التحويل اتسجلت مع الطلب', 'The transfer picture is attached')
                        : L('صوّر تحويل فودافون كاش وابعته', 'Photograph the transfer and send it')}
                    </span>
                    <label className={'shrink-0 cursor-pointer rounded-full px-3 py-1.5 text-[11px] font-bold ' + (proofPath ? 'border border-line bg-white text-muted' : 'bg-brand text-on-brand')}>
                      {proofBusy ? L('بيرفع...', 'Uploading...') : proofPath ? L('تغيير الصورة', 'Change') : L('اختار صورة', 'Choose')}
                      <input
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        className="hidden"
                        onChange={(event) => void pickProof(event.target.files?.[0] ?? null)}
                      />
                    </label>
                  </div>
                  {proofPreview && (
                    <img
                      src={proofPreview}
                      alt={L('صورة التحويل', 'Transfer picture')}
                      className="mt-2 h-24 w-24 rounded-lg border border-line object-cover"
                    />
                  )}
                  {!proofPath && !proofBusy && (
                    <p className="mt-1 text-[11px] font-bold text-clay-500">
                      {L('من غير الصورة دي الطلب مش هينفع يتبعت', 'The order cannot be sent without this picture')}
                    </p>
                  )}
                  {proofError && <p className="mt-1 text-[11px] font-bold text-clay-500">{proofError}</p>}
                </div>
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

            {delivery?.estimate && (() => {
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
        <div className="border-t border-line bg-white px-4 py-3">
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

          <div className="mb-1 flex items-center justify-between text-[13px] text-muted-50">
            <span>{L('الطلبات', 'Items')}</span>
            <span>{money(subtotal)}</span>
          </div>
          {mode === 'delivery' && (
            <div className="mb-1 flex items-center justify-between text-[13px] text-muted-50">
              <span>
                {collect ? L('استلام من المحل', 'Collect from the shop') : L('التوصيل', 'Delivery')}
                {!collect && location && pinBand ? ' · ' + pinBand.name : ''}
              </span>
              <span>{!collect && location && outsideRange ? L('بره النطاق', 'out of range') : money(fee)}</span>
            </div>
          )}
          <div className="mb-2 flex items-center justify-between">
            <span className="text-sm text-muted-50">{t('total')}</span>
            <span className="font-display text-xl text-brand-strong">{money(total)}</span>
          </div>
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
            <TurnstileWidget siteKey={captchaSiteKey} nonce={captchaNonce} onToken={setCaptchaToken} />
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
    </div>
  )
}
