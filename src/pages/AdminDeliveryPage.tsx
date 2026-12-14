import { Suspense, lazy, useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { Bike, MapPin, Plus, Save, ShieldAlert, Trash2 } from 'lucide-react'
import StaffNav from '../components/StaffNav'
import { CONSOLE_PAGE, ConsoleGlow, ConsoleStyle, PageHeader } from '../components/console'
import ConsoleSectionNav from '../components/ConsoleSectionNav'
// Leaflet and its tiles are ~150 kB plus a hundred requests. The page does not need them
// until the owner asks to see the map, so the whole thing is fetched on the tap.
const ShopCoverageMap = lazy(() => import('../components/ShopCoverageMap'))
import { useShop, useShopPath } from '../context/ShopContext'
import { getBaristaSession, lastUserId, isAdminSession } from '../lib/baristaAuth'
import OfflineBanner from '../components/OfflineBanner'
import { loadAdminSnapshot, preloadAdminSnapshot, useAdminCopy } from '../lib/adminCache'
import { looksOffline, useAdminQueue } from '../lib/adminQueue'
import { amIPlatformAdmin, savedShopAccess, shopAccessWithin, type ShopRole } from '../lib/staff'
import {
  dayName,
  getDeliverySettings,
  distanceKm,
  patchDeliverySettings,
  WEEK_ORDER,
  type DeliveryArea,
  type DeliveryHours,
  type DeliverySettings,
  DeliveryError,
} from '../lib/delivery'
import AccessDeniedOrOffline from '../components/AccessDeniedOrOffline'

const DEFAULT_OPEN = '12:00'
const DEFAULT_CLOSE = '23:00'

/** Every day gets a row, and a day the shop never set starts on the same hours as
 *  the rest, so switching delivery on is one switch rather than seven entries. */
function hoursWithDefaults(hours: DeliveryHours): DeliveryHours {
  const next: DeliveryHours = {}
  for (let day = 0; day < 7; day += 1) {
    next[String(day)] = hours[String(day)] ?? { open: DEFAULT_OPEN, close: DEFAULT_CLOSE }
  }
  return next
}

/** A shop that moves more than this in one edit is almost certainly a mis-tap or a
 *  pin dropped somewhere else, so the card says how far before it saves. */
const PIN_MOVE_WARN_KM = 5

/** Egypt, roughly: anything outside this box is not a shop pin at all. */
const EGYPT = { latMin: 22, latMax: 32, lngMin: 24, lngMax: 36 }

/** What the delivery screen saves: the settings it read and the access it opened under. */
type DeliveryCopy = { settings: DeliverySettings; role: ShopRole | null; canManage: boolean }

export default function AdminDeliveryPage() {
  const location = useLocation()
  const p = useShopPath()
  const shop = useShop()
  const navigate = useNavigate()
  // The phone's own copy first: the delivery settings it last read and the role it got here.
  const seedUser = lastUserId()
  const seedCopy = seedUser ? loadAdminSnapshot<DeliveryCopy>('delivery', shop.id, seedUser) : null
  const seedAccess = savedShopAccess(shop.id)
  const [role, setRole] = useState<ShopRole | null>(seedAccess?.role ?? seedCopy?.data.role ?? null)
  const [manager, setManager] = useState(
    Boolean(seedAccess?.canManage) || Boolean(seedCopy?.data.canManage),
  )
  const [checking, setChecking] = useState(!seedCopy && !seedAccess)
  const [settings, setSettings] = useState<DeliverySettings | null>(seedCopy?.data.settings ?? null)
  const [showMap, setShowMap] = useState(false)
  const [hours, setHours] = useState<DeliveryHours>({})
  const [areas, setAreas] = useState<DeliveryArea[]>([])
  const [loading, setLoading] = useState(!seedCopy)
  const [saving, setSaving] = useState(false)
  const [dirty, setDirty] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [locating, setLocating] = useState(false)
  const [locError, setLocError] = useState<string | null>(null)
  /** How precise the phone said its own fix was, in metres. */
  const [pinAccuracy, setPinAccuracy] = useState<number | null>(null)
  /** The pin the shop had when this screen opened, to measure a move against. */
  const [loadedPin, setLoadedPin] = useState<{ lat: number; lng: number } | null>(null)
  const [userId, setUserId] = useState<string | null>(seedUser)
  // What the database last confirmed, so the save can send only what he changed.
  const baselineRef = useRef<DeliverySettings | null>(null)
  // The settings this phone last read, so the page opens on them with no connection.
  const copy = useAdminCopy<DeliveryCopy>('delivery', shop.id, userId)
  // IndexedDB holds the whole copy; reading it is local and costs milliseconds.
  useEffect(() => {
    if (seedCopy || !seedUser) return
    let cancelled = false
    void preloadAdminSnapshot('delivery', shop.id, seedUser).then(() => {
      if (cancelled) return
      const copy = loadAdminSnapshot<DeliveryCopy>('delivery', shop.id, seedUser)
      if (!copy) return
      setSettings(copy.data.settings)
      setRole((current) => current ?? copy.data.role)
      setManager((current) => current || copy.data.canManage)
      setChecking(false)
      setLoading(false)
    })
    return () => { cancelled = true }
  }, [seedCopy, seedUser, shop.id])

  // Settings that could not reach the database wait on the phone and go by themselves.
  const queue = useAdminQueue(shop.id, userId)
  const [pinMoveConfirm, setPinMoveConfirm] = useState(false)

  useEffect(() => {
    let cancelled = false
    async function boot() {
      const session = await getBaristaSession()
      if (!session) {
        navigate('/login', { replace: true, state: { from: location.pathname } })
        return
      }
      const access = await shopAccessWithin(shop.id).catch(() => null)
      const platformAdmin = await amIPlatformAdmin().catch(() => false)
      const saved = access?.canManage ? null : loadAdminSnapshot<DeliveryCopy>('delivery', shop.id, session.user.id)
      const isManager = isAdminSession(session) || access?.canManage || platformAdmin || Boolean(saved?.data.canManage)
      if (cancelled) return
      setUserId(session.user.id)
      setRole(access?.role ?? saved?.data.role ?? null)
      setManager(Boolean(isManager))
      setChecking(false)
      if (!isManager) return
      try {
        const loaded = await getDeliverySettings(shop.id)
        if (cancelled) return
        setSettings(loaded)
        setLoadedPin(loaded.latitude !== null && loaded.longitude !== null ? { lat: loaded.latitude, lng: loaded.longitude } : null)
        setHours(hoursWithDefaults(loaded.hours))
        setAreas(loaded.areas)
        baselineRef.current = loaded
        copy.save({ settings: loaded, role, canManage: true })
      } catch (loadError) {
        // The settings as this phone last read them, with the time they were read.
        const saved = copy.restore()
        if (saved && !cancelled) {
          setSettings(saved.settings)
          setLoadedPin(saved.settings.latitude !== null && saved.settings.longitude !== null ? { lat: saved.settings.latitude, lng: saved.settings.longitude } : null)
          setHours(hoursWithDefaults(saved.settings.hours))
          setAreas(saved.settings.areas)
          // What he is looking at is the baseline: the save below sends only the fields
          // that differ from it, so a field another device changed meanwhile is untouched.
          baselineRef.current = saved.settings
          setError(null)
        } else if (!cancelled) {
          setError(loadError instanceof DeliveryError ? loadError.userMessage : 'تعذر تحميل إعدادات التوصيل')
        }
      } finally {
        if (!cancelled) setLoading(false)
      }
    }
    void boot()
    return () => { cancelled = true }
  }, [copy.restore, copy.save, navigate, p, role, shop.id])

  // The owner is standing in his own shop when he does this, so the phone's own
  // position is the most accurate pin there is: no map to fight on a 390px screen.
  function useCurrentPlace() {
    setLocError(null)
    if (!('geolocation' in navigator)) {
      setLocError('الجهاز ده مش بيدعم تحديد المكان')
      return
    }
    setLocating(true)
    navigator.geolocation.getCurrentPosition(
      (position) => {
        patch({
          latitude: Number(position.coords.latitude.toFixed(6)),
          longitude: Number(position.coords.longitude.toFixed(6)),
        })
        setPinAccuracy(Math.round(position.coords.accuracy))
        setLocating(false)
        setNotice('اتسجل مكان المحل من الموبايل — احفظ عشان يتحفظ')
      },
      () => {
        setLocating(false)
        setLocError('مقدرناش نجيب مكانك، جرّب تاني أو دوس على الخريطة')
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 },
    )
  }

  function patch(changes: Partial<DeliverySettings>) {
    // Any new pin is a new question, so a confirmation never carries over.
    setPinMoveConfirm(false)
    setSettings((current) => (current ? { ...current, ...changes } : current))
    setDirty(true)
    setNotice(null)
  }

  function setDay(day: number, next: { open?: string; close?: string; closed?: boolean }) {
    setHours((current) => ({ ...current, [String(day)]: { ...current[String(day)], ...next } }))
    setDirty(true)
    setNotice(null)
  }

  function updateArea(id: string, changes: Partial<DeliveryArea>) {
    setAreas((current) => current.map((area) => (area.id === id ? { ...area, ...changes } : area)))
    setDirty(true)
    setNotice(null)
  }

  function addArea() {
    const id = 'a' + Date.now().toString(36)
    setAreas((current) => [...current, { id, name: '', fee: 0, active: true }])
    setDirty(true)
    setNotice(null)
  }

  function removeArea(id: string) {
    setAreas((current) => current.filter((area) => area.id !== id))
    setDirty(true)
    setNotice(null)
  }

  async function handleSave() {
    if (!settings || saving) return
    if (pinProblem) {
      setError(pinProblem)
      return
    }
    // A pin that jumps kilometres away moves every band with it, so it is never
    // saved on a single tap: the first tap says how far, the second one means it.
    if (pinMoveKm !== null && pinMoveKm > PIN_MOVE_WARN_KM && !pinMoveConfirm) {
      setPinMoveConfirm(true)
      setError(null)
      return
    }
    const named = areas.filter((area) => area.name.trim() !== '')
    if (named.length !== areas.length) {
      setError('كل منطقة محتاجة اسم')
      return
    }
    setSaving(true)
    setError(null)
    const payload: DeliverySettings = {
      ...settings,
      hours,
      areas: named.map((area) => ({ ...area, name: area.name.trim(), fee: Number(area.fee) || 0 })),
    }
    // Only what he actually changed goes out. A field someone else changed on another
    // device is not part of this save, so it cannot be overwritten by a phone that was
    // offline when it happened.
    const base = baselineRef.current
    const fields: Array<keyof DeliverySettings> = ['enabled', 'name', 'minimum', 'hours', 'areas', 'payment_cash', 'payment_vodafone', 'vodafone_number', 'estimate', 'latitude', 'longitude']
    const changed: Partial<DeliverySettings> = {}
    for (const key of fields) {
      if (!base || JSON.stringify(base[key]) !== JSON.stringify(payload[key])) {
        (changed as Record<string, unknown>)[key] = payload[key]
      }
    }
    const changedKeys = Object.keys(changed)
    if (changedKeys.length === 0) {
      setDirty(false)
      setNotice('مفيش تغييرات تحفظها')
      return
    }
    // No connection is not a lost save: each changed field is kept on the phone on its
    // own and sent when the line is back. Sending a field twice lands the same value.
    if (navigator.onLine === false) {
      queue.add(changedKeys.map((key) => ({ kind: 'deliveryField' as const, key, value: (changed as Record<string, unknown>)[key] })))
      baselineRef.current = payload
      setDirty(false)
      setNotice('إعدادات التوصيل اتحفظت على التليفون — هتترفع لوحدها أول ما الشبكة ترجع')
      setSaving(false)
      return
    }
    try {
      const saved = await patchDeliverySettings(changed, shop.id)
      setSettings({
        enabled: Boolean(saved.enabled),
        name: saved.name ?? 'دليفري',
        minimum: Number(saved.minimum ?? 0),
        hours: saved.hours ?? {},
        areas: Array.isArray(saved.areas) ? saved.areas : [],
        payment_cash: saved.payment_cash !== false,
        payment_vodafone: Boolean(saved.payment_vodafone),
        vodafone_number: saved.vodafone_number ?? '',
        estimate: saved.estimate ?? '',
        latitude: saved.latitude === null || saved.latitude === undefined ? null : Number(saved.latitude),
        longitude: saved.longitude === null || saved.longitude === undefined ? null : Number(saved.longitude),
      })
      baselineRef.current = {
        enabled: Boolean(saved.enabled),
        name: saved.name ?? 'دليفري',
        minimum: Number(saved.minimum ?? 0),
        hours: saved.hours ?? {},
        areas: Array.isArray(saved.areas) ? saved.areas : [],
        payment_cash: saved.payment_cash !== false,
        payment_vodafone: Boolean(saved.payment_vodafone),
        vodafone_number: saved.vodafone_number ?? '',
        estimate: saved.estimate ?? '',
        latitude: saved.latitude === null || saved.latitude === undefined ? null : Number(saved.latitude),
        longitude: saved.longitude === null || saved.longitude === undefined ? null : Number(saved.longitude),
      }
      setLoadedPin(saved.latitude === null || saved.latitude === undefined || saved.longitude === null || saved.longitude === undefined ? null : { lat: Number(saved.latitude), lng: Number(saved.longitude) })
      setPinMoveConfirm(false)
      setPinAccuracy(null)
      setHours(hoursWithDefaults(saved.hours ?? {}))
      setAreas(Array.isArray(saved.areas) ? saved.areas : [])
      setDirty(false)
      setNotice('تم حفظ إعدادات التوصيل')
    } catch (saveError) {
      if (looksOffline(saveError)) {
        queue.add(changedKeys.map((key) => ({ kind: 'deliveryField' as const, key, value: (changed as Record<string, unknown>)[key] })))
        baselineRef.current = payload
        setDirty(false)
        setNotice('إعدادات التوصيل اتحفظت على التليفون — هتترفع لوحدها أول ما الشبكة ترجع')
        setError(null)
      } else {
        setError(saveError instanceof DeliveryError ? saveError.userMessage : 'تعذر الحفظ')
      }
    } finally {
      setSaving(false)
    }
  }

  if (checking) return <Message>جارِ التحقق من الصلاحية...</Message>
  if (!manager) {
    return (
      <Message>
        <ShieldAlert className="mx-auto mb-3 h-8 w-8 text-[#c5683e]" aria-hidden="true" />
        <AccessDeniedOrOffline shopId={shop.id} />
        <Link to={p('barista')} className="mt-4 inline-flex rounded-full bg-[#8ee035] px-4 py-2 font-bold text-white">العودة للطلبات</Link>
      </Message>
    )
  }
  if (loading) return <Message>جارِ تحميل إعدادات التوصيل...</Message>
  if (!settings) return <Message>تعذر تحميل إعدادات التوصيل</Message>

  const pinAccuracyText = pinAccuracy === null ? null : `دقة المكان اللي الموبايل بعته: ±${pinAccuracy} متر`
  const pinProblem =
    settings && ((settings.latitude === null) !== (settings.longitude === null))
      ? 'مكان المحل محتاج نقطة — استخدم «مكان المحل دلوقتي»'
      : settings && settings.latitude !== null && settings.longitude !== null &&
          (!(settings.latitude >= EGYPT.latMin && settings.latitude <= EGYPT.latMax) ||
           !(settings.longitude >= EGYPT.lngMin && settings.longitude <= EGYPT.lngMax))
        ? 'الإحداثيات دي برّه مصر — راجعها'
        : null
  const pinMoveKm =
    settings && settings.latitude !== null && settings.longitude !== null && loadedPin
      ? distanceKm({ lat: settings.latitude, lng: settings.longitude }, loadedPin)
      : null
  const todayDow = new Date().getDay()

  return (
    <div dir="rtl" className={`${CONSOLE_PAGE} pf-console`}>
      <ConsoleStyle />
      <ConsoleGlow />
      <StaffNav admin role={role} shell />
      <main className="relative z-10 mx-auto max-w-3xl lg:max-w-5xl xl:max-w-6xl pb-10 pt-4">
        {copy.offline && (
          <OfflineBanner
            offline
            savedAt={copy.savedAt}
            pending={queue.pending}
            failed={queue.failed}
            syncing={queue.syncing}
            keptLabel="إعدادات"
            onSync={() => { void queue.sync().then((result) => { if (result && result.sent > 0) window.location.reload() }) }}
            onDropFailed={() => undefined}
          />
        )}
        <PageHeader
          brand={{ color: shop.brand_color, logo: shop.logo_url, name: shop.name_ar }}
          icon={<Bike className="h-4 w-4" aria-hidden="true" />}
          title="التوصيل"
          subtitle="الطلبات اللي بتيجي من بره المحل: المواعيد، المناطق وأجرتها، والحد الأدنى."
        />
        <ConsoleSectionNav current="delivery" />

        {notice && (
          <p className="mb-3 rounded-2xl border border-[rgba(142,224,53,0.25)] bg-[rgba(142,224,53,0.10)] px-3 py-2 text-[13px] font-bold text-[#8ee035]">{notice}</p>
        )}
        {error && (
          <p className="mb-3 rounded-2xl border border-[#ff6b6b]/30 bg-[#ff6b6b]/10 px-3 py-2 text-[13px] font-bold text-[#ffb4b4]">{error}</p>
        )}

        <Card title="حالة التوصيل">
          <SwitchRow
            label="التوصيل شغّال"
            hint="لما يتقفل، العميل مايشوفش اختيار التوصيل والطلبات بتترفض من السيرفر."
            checked={settings.enabled}
            onChange={(value) => patch({ enabled: value })}
          />
          <Field label="اسم الخدمة اللي العميل يشوفه">
            <input
              value={settings.name}
              onChange={(event) => patch({ name: event.target.value })}
              placeholder="دليفري"
              className="h-11 w-full rounded-xl border border-[rgba(255,255,255,0.15)] bg-white/[0.045] px-3 text-[16px] md:text-sm font-bold outline-none focus:border-[#8ee035]"
            />
          </Field>
          <div className="grid grid-cols-2 gap-2">
            <Field label="الحد الأدنى للطلب (ج.م)">
              <input
                type="number"
                inputMode="decimal"
                min={0}
                step="0.5"
                value={settings.minimum}
                onChange={(event) => patch({ minimum: Number(event.target.value) })}
                className="h-11 w-full rounded-xl border border-[rgba(255,255,255,0.15)] bg-white/[0.045] px-3 text-[16px] md:text-sm font-bold outline-none focus:border-[#8ee035]"
              />
            </Field>
            <Field label="وقت التوصيل التقريبي">
              <input
                value={settings.estimate}
                onChange={(event) => patch({ estimate: event.target.value })}
                placeholder="30-45 دقيقة"
                className="h-11 w-full rounded-xl border border-[rgba(255,255,255,0.15)] bg-white/[0.045] px-3 text-[16px] md:text-sm font-bold outline-none focus:border-[#8ee035]"
              />
            </Field>
          </div>
        </Card>

        <Card title="مكان المحل" hint="كل المسافات بتتحسب من النقطة دي. حدّدها وانت واقف على باب المحل، وهي المكان الوحيد اللي بيتغيّر منه عنوان المحل.">
          <div className="rounded-xl border border-white/10 bg-white/[0.04] px-3 py-2">
            <p className="text-[11.5px] font-bold leading-5 text-white/60">
              {settings.latitude !== null && settings.longitude !== null
                ? 'مكان المحل متسجل على الخريطة'
                : 'مكان المحل مش متحدد لسه — دوس على «مكان المحل دلوقتي»'}
            </p>
            <div className="mt-2 flex items-center gap-1.5">
              <button
                type="button"
                onClick={useCurrentPlace}
                disabled={locating}
                className="inline-flex min-h-11 flex-1 items-center justify-center gap-1 rounded-full bg-[#8ee035] px-3 text-[12.5px] font-bold text-[#07170f] disabled:opacity-50"
              >
                <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
                {locating ? 'بيجيب...' : 'مكان المحل دلوقتي'}
              </button>
              {settings.latitude !== null && settings.longitude !== null && (
                <a
                  href={`https://www.google.com/maps/search/?api=1&query=${settings.latitude},${settings.longitude}`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex min-h-11 items-center justify-center rounded-full border border-[rgba(255,255,255,0.15)] px-3.5 text-[12.5px] font-bold text-white/70"
                >
                  الخريطة
                </a>
              )}
            </div>
          </div>
          {settings.latitude !== null && settings.longitude !== null && (
            <p className="px-1 text-[10.5px] leading-4 text-white/45">
              الإحداثيات المحفوظة: <span dir="ltr">{`${settings.latitude}, ${settings.longitude}`}</span>
            </p>
          )}
          {locError && <p className="text-[11px] font-bold text-[#ffb4b4]">{locError}</p>}
          {pinAccuracyText && (
            <p className="text-[11px] font-bold text-white/60">{pinAccuracyText}</p>
          )}
          {pinProblem && (
            <p className="text-[11px] font-bold text-[#ffb4b4]">{pinProblem}</p>
          )}
          {pinMoveKm !== null && pinMoveKm > PIN_MOVE_WARN_KM && (
            <p role="status" className="rounded-xl border border-[#ff9f1c]/30 bg-[#ff9f1c]/10 px-3 py-2 text-[11.5px] font-bold leading-5 text-[#ffcf8a]">
              المكان الجديد بعيد عن مكان المحل الحالي بـ {pinMoveKm.toFixed(1)} كم، وكل مناطق التوصيل هتتحسب من المكان الجديد.
              {pinMoveConfirm ? ' دوس «حفظ» تاني لو ده المكان الصح.' : ''}
            </p>
          )}
        </Card>

        <Card title="مواعيد التوصيل" hint="كل يوم له موعده، وكل يوم تقدر تقفله لوحده.">
          <div className="flex flex-col gap-1.5">
            {WEEK_ORDER.map((day) => {
              const row = hours[String(day)] ?? { open: DEFAULT_OPEN, close: DEFAULT_CLOSE }
              const closed = Boolean(row.closed)
              const isToday = day === todayDow
              return (
                <div
                  key={day}
                  className={`rounded-xl border px-2.5 py-2 ${isToday ? 'border-[rgba(142,224,53,0.25)] bg-[#8ee035]/10' : 'border-white/10 bg-white/[0.045]'}`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-1.5 text-[13.5px] font-extrabold">
                      {dayName(day)}
                      {isToday && <span className="rounded-full bg-[#8ee035]/15 px-1.5 py-0.5 text-[10px] font-bold text-[#8ee035]">النهارده</span>}
                      {closed && <span className="text-[11px] font-bold text-[#ffb4b4]">مقفول</span>}
                    </span>
                    <button
                      type="button"
                      role="switch"
                      // The switch is on when the shop is open, so its state has to read
                      // that way too: it used to announce «مقفول» and off while sitting
                      // there green and open, which is a lie to anyone using a screen reader.
                      aria-checked={!closed}
                      aria-label={`${dayName(day)} — ${closed ? 'مقفول' : 'مفتوح'}`}
                      onClick={() => setDay(day, { closed: !closed })}
                      className="flex min-h-11 w-12 shrink-0 items-center justify-center"
                    >
                      <span className={`relative block h-6 w-11 rounded-full border transition ${closed ? 'border-[#9fb8a8] bg-[#dbe4da]' : 'border-[#5aa61e] bg-[#8ee035]'}`}>
                        <span className={`absolute top-[1px] h-5 w-5 rounded-full bg-white shadow-sm transition-all ${closed ? 'start-[22px]' : 'start-0.5'}`} />
                      </span>
                    </button>
                  </div>
                  {!closed && (
                    <div className="mt-1.5 flex items-center gap-1.5" dir="ltr">
                      <input
                        type="time"
                        lang="ar-EG"
                        aria-label={`فتح ${dayName(day)}`}
                        value={row.open ?? DEFAULT_OPEN}
                        onChange={(event) => setDay(day, { open: event.target.value })}
                        className="h-11 min-w-0 flex-1 rounded-lg border border-[rgba(255,255,255,0.15)] bg-white/[0.045] px-2 text-[16px] md:text-[13px] font-bold outline-none focus:border-[#8ee035]"
                      />
                      <span className="shrink-0 text-[12px] text-[#9aa39a]">→</span>
                      <input
                        type="time"
                        lang="ar-EG"
                        aria-label={`قفل ${dayName(day)}`}
                        value={row.close ?? DEFAULT_CLOSE}
                        onChange={(event) => setDay(day, { close: event.target.value })}
                        className="h-11 min-w-0 flex-1 rounded-lg border border-[rgba(255,255,255,0.15)] bg-white/[0.045] px-2 text-[16px] md:text-[13px] font-bold outline-none focus:border-[#8ee035]"
                      />
                    </div>
                  )}
                </div>
              )
            })}
          </div>
          <p className="mt-2 text-[11px] leading-5 text-white/45">المواعيد بتوقيت القاهرة. لو القفل بعد نص الليل، اكتبه زي 02:00 وهو بيتحسب كامتداد لليوم.</p>
        </Card>

        {/* The save button belongs above the areas, not over them: a bar pinned to the
            bottom of the screen covered the last row he was editing, and a save he
            cannot see past is a save he does not trust. It stays on screen while he
            scrolls the areas, and the list ends with nothing on top of it. */}
        <div className={`mb-3 rounded-2xl border px-3 py-2 ${dirty ? 'border-[#ff9f1c]/50 bg-[#ff9f1c]/10' : 'border-white/10 bg-[#07170f]/95'}`}>
          {/* Two states, each said plainly: there is something to save, or there is not.
              Before, the button looked like a disabled label until a field changed, so an
              owner could not tell how saving works. */}
          <p className={`mb-1.5 text-[12px] font-bold ${dirty ? 'text-[#ffcf8a]' : 'text-white/50'}`}>
            {dirty ? 'فيه تغييرات لسه ما اتحفظتش' : 'كل التغييرات محفوظة'}
          </p>
          <button
            type="button"
            onClick={() => void handleSave()}
            disabled={saving || !dirty}
            className={`inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-full px-4 text-sm font-extrabold active:scale-[0.98] ${dirty ? 'bg-[#8ee035] text-[#07170f]' : 'border border-white/20 bg-transparent text-white/70'}`}
          >
            <Save className="h-4 w-4" aria-hidden="true" /> {saving ? 'جارِ الحفظ...' : pinMoveConfirm ? 'أيوة، احفظ المكان الجديد' : dirty ? 'حفظ إعدادات التوصيل' : 'مفيش تغييرات عشان تتحفظ'}
          </button>
        </div>

        <Card title="المناطق وأجرة التوصيل" hint="كل منطقة ليها أجرتها. الأجرة دي اللي بتتضاف على الطلب.">
          <div className="flex flex-col gap-2">
            {areas.length === 0 && <p className="rounded-xl border border-dashed border-[#ded5c7] px-3 py-6 text-center text-[13px] text-white/50">مفيش مناطق لسه. ضيف منطقة عشان التوصيل يشتغل.</p>}
            {areas.map((area) => (
              <div key={area.id} className="rounded-xl border border-white/10 bg-white/[0.045] p-2">
                <div className="flex items-center gap-1.5">
                  <input
                    value={area.name}
                    onChange={(event) => updateArea(area.id, { name: event.target.value })}
                    placeholder="اسم المنطقة"
                    aria-label="اسم المنطقة"
                    className="h-11 min-w-0 flex-1 rounded-lg border border-[rgba(255,255,255,0.15)] px-2 text-[16px] md:text-[13px] font-bold outline-none focus:border-[#8ee035]"
                  />
                  <button
                    type="button"
                    role="switch"
                    aria-checked={area.active !== false}
                    aria-label={`${area.name || 'المنطقة'} متاحة`}
                    onClick={() => updateArea(area.id, { active: area.active === false })}
                    className="flex min-h-11 w-12 shrink-0 items-center justify-center"
                  >
                    <span className={`relative block h-6 w-11 rounded-full border transition ${area.active === false ? 'border-[#9fb8a8] bg-[#dbe4da]' : 'border-[#5aa61e] bg-[#8ee035]'}`}>
                      <span className={`absolute top-[1px] h-5 w-5 rounded-full bg-white shadow-sm transition-all ${area.active === false ? 'start-[22px]' : 'start-0.5'}`} />
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => removeArea(area.id)}
                    aria-label={`حذف ${area.name || 'المنطقة'}`}
                    className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-[#c5683e] active:scale-90"
                  >
                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
                <div className="mt-1.5 grid grid-cols-2 gap-1.5">
                  <label className="flex flex-col gap-0.5 rounded-lg border border-white/10 bg-white/[0.04] px-2 py-1.5">
                    <span className="text-[10.5px] font-bold text-white/50">أجرة التوصيل (ج.م)</span>
                    <input
                      type="number"
                      inputMode="decimal"
                      min={0}
                      step="0.5"
                      value={area.fee}
                      onChange={(event) => updateArea(area.id, { fee: Number(event.target.value) })}
                      aria-label={`أجرة ${area.name || 'المنطقة'}`}
                      className="h-11 w-full min-w-0 bg-transparent text-[16px] md:text-[15px] font-extrabold outline-none focus:text-[#8ee035]"
                    />
                  </label>
                  <label className="flex flex-col gap-0.5 rounded-lg border border-white/10 bg-white/[0.04] px-2 py-1.5">
                    <span className="text-[10.5px] font-bold text-white/50">لحد كام كيلو</span>
                    <input
                      type="number"
                      inputMode="decimal"
                      min={0}
                      step="0.5"
                      value={area.radius_km ?? ''}
                      onChange={(event) => updateArea(area.id, { radius_km: event.target.value === '' ? null : Number(event.target.value) })}
                      placeholder="—"
                      aria-label={`بعد ${area.name || 'المنطقة'} بالكيلومتر`}
                      className="h-11 w-full min-w-0 bg-transparent text-[16px] md:text-[15px] font-extrabold outline-none focus:text-[#8ee035]"
                    />
                  </label>
                </div>
              </div>
            ))}
          </div>
          <button
            type="button"
            onClick={addArea}
            className="mt-2 inline-flex min-h-11 items-center gap-1.5 rounded-full border border-[#8ee035] px-3.5 text-[13px] font-bold text-[#8ee035] active:scale-95"
          >
            <Plus className="h-4 w-4" aria-hidden="true" /> ضيف منطقة
          </button>
          <p className="mt-1 text-[11px] leading-5 text-white/45">أجرة التوصيل بتتضاف على إجمالي الطلب، وبتتحسب ضمن إيراد الطلب في التقارير.</p>
        </Card>

        <Card title="التغطية" hint="دواير بمقياس واحد من مكان المحل: كل دايرة أجرتها، واللي بره آخر دايرة مفيش توصيل ليه.">
          {showMap ? (
            <Suspense
              fallback={<div className="h-[300px] w-full animate-pulse rounded-xl bg-white/[0.06]" />}
            >
              <ShopCoverageMap lat={settings.latitude} lng={settings.longitude} areas={areas} />
            </Suspense>
          ) : (
            <button
              type="button"
              onClick={() => setShowMap(true)}
              className="flex h-[300px] w-full flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-white/15 bg-white/[0.03] text-[13px] font-extrabold text-[#8ee035] active:scale-[0.99]"
            >
              <MapPin className="h-6 w-6" aria-hidden="true" />
              اعرض خريطة التغطية
              <span className="text-[11px] font-bold text-white/45">الخريطة وصورها بتنزل وقت ما تفتحها بس</span>
            </button>
          )}
          <p className="rounded-xl border border-white/10 bg-white/[0.04] px-3 py-2 text-[11.5px] font-bold leading-5 text-white/60">
            الخريطة دي للعرض بس. مكان المحل بيتغيّر من «مكان المحل» فوق، والدوس على الخريطة مش بيحرّك الدبوس.
          </p>
          <p className="text-[11px] leading-5 text-white/45">الطلب من غير لوكيشن بيتحسب بأعلى فئة، والمحل بيظبطها مع العميل في التليفون.</p>
        </Card>

        <Card title="الدفع">
          <SwitchRow
            label="كاش عند الاستلام"
            hint="العميل بيدفع للسواق."
            checked={settings.payment_cash}
            onChange={(value) => patch({ payment_cash: value })}
          />
          {/* Cash is the only way a guest pays, so turning it off closes online orders
              instead of leaving a second method to fall back on. */}
          {!settings.payment_cash && (
            <p className="text-[12px] font-bold text-[#ffb4b4]">الكاش هو طريقة الدفع الوحيدة. لو قفلته، الطلبات الأونلاين مش هتتقبل.</p>
          )}
        </Card>
      </main>

    </div>
  )
}

function Card({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <section className="mb-3 rounded-2xl border border-white/10 bg-white/[0.045] p-3 shadow-sm sm:p-4">
      <h2 className="font-bold text-[15px]">{title}</h2>
      {hint && <p className="mt-0.5 mb-2 text-[11px] leading-5 text-white/45">{hint}</p>}
      <div className={hint ? 'flex flex-col gap-2' : 'mt-2 flex flex-col gap-2'}>{children}</div>
    </section>
  )
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="flex flex-col gap-1">
      <span className="text-[12px] font-bold text-white/60">{label}</span>
      {children}
    </label>
  )
}

function SwitchRow({ label, hint, checked, onChange }: { label: string; hint?: string; checked: boolean; onChange: (value: boolean) => void }) {
  return (
    <div className="flex items-center justify-between gap-3 rounded-xl border border-white/10 bg-white/[0.04] px-3 py-2.5">
      <div className="min-w-0">
        <p className="text-[13.5px] font-extrabold">{label}</p>
        {hint && <p className="mt-0.5 text-[11px] leading-5 text-white/45">{hint}</p>}
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        onClick={() => onChange(!checked)}
        className="flex min-h-11 w-12 shrink-0 items-center justify-center"
      >
        <span className={`relative block h-6 w-11 rounded-full border transition ${checked ? 'border-[#5aa61e] bg-[#8ee035]' : 'border-[#9fb8a8] bg-[#dbe4da]'}`}>
          <span className={`absolute top-[1px] h-5 w-5 rounded-full bg-white shadow-sm transition-all ${checked ? 'start-0.5' : 'start-[22px]'}`} />
        </span>
      </button>
    </div>
  )
}

function Message({ children }: { children: ReactNode }) {
  return <div className="flex min-h-screen items-center justify-center bg-[#07170f] px-6 text-center text-sm text-white/60"><div>{children}</div></div>
}
