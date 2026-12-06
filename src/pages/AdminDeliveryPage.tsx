import { useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Bike, MapPin, Plus, Save, ShieldAlert, Trash2 } from 'lucide-react'
import StaffNav from '../components/StaffNav'
import { useShop, useShopPath } from '../context/ShopContext'
import { getBaristaSession, isAdminSession } from '../lib/baristaAuth'
import { amIPlatformAdmin, shopAccess, type ShopRole } from '../lib/staff'
import {
  dayName,
  getDeliverySettings,
  distanceKm,
  saveDeliverySettings,
  WEEK_ORDER,
  type DeliveryArea,
  type DeliveryHours,
  type DeliverySettings,
  DeliveryError,
} from '../lib/delivery'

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

export default function AdminDeliveryPage() {
  const p = useShopPath()
  const shop = useShop()
  const navigate = useNavigate()
  const [role, setRole] = useState<ShopRole | null>(null)
  const [manager, setManager] = useState(false)
  const [checking, setChecking] = useState(true)
  const [settings, setSettings] = useState<DeliverySettings | null>(null)
  const [hours, setHours] = useState<DeliveryHours>({})
  const [areas, setAreas] = useState<DeliveryArea[]>([])
  const [loading, setLoading] = useState(true)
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
  const [pinMoveConfirm, setPinMoveConfirm] = useState(false)

  useEffect(() => {
    let cancelled = false
    async function boot() {
      const session = await getBaristaSession()
      if (!session) {
        navigate(p('barista/login'))
        return
      }
      const access = await shopAccess(shop.id).catch(() => null)
      const platformAdmin = await amIPlatformAdmin().catch(() => false)
      const isManager = isAdminSession(session) || access?.canManage || platformAdmin
      if (cancelled) return
      setRole(access?.role ?? null)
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
      } catch (loadError) {
        if (!cancelled) setError(loadError instanceof DeliveryError ? loadError.userMessage : 'تعذر تحميل إعدادات التوصيل')
      } finally {
        if (!cancelled) setLoading(false)
      }
    }
    void boot()
    return () => { cancelled = true }
  }, [navigate, p, shop.id])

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
        setLocError('مقدرناش نجيب مكانك، جرّب تاني أو اكتب الإحداثيات')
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
    try {
      const saved = await saveDeliverySettings(
        {
          ...settings,
          hours,
          areas: named.map((area) => ({ ...area, name: area.name.trim(), fee: Number(area.fee) || 0 })),
        },
        shop.id,
      )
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
      setLoadedPin(saved.latitude === null || saved.latitude === undefined || saved.longitude === null || saved.longitude === undefined ? null : { lat: Number(saved.latitude), lng: Number(saved.longitude) })
      setPinMoveConfirm(false)
      setPinAccuracy(null)
      setHours(hoursWithDefaults(saved.hours ?? {}))
      setAreas(Array.isArray(saved.areas) ? saved.areas : [])
      setDirty(false)
      setNotice('تم حفظ إعدادات التوصيل')
    } catch (saveError) {
      setError(saveError instanceof DeliveryError ? saveError.userMessage : 'تعذر الحفظ')
    } finally {
      setSaving(false)
    }
  }

  if (checking) return <Message>جارِ التحقق من الصلاحية...</Message>
  if (!manager) {
    return (
      <Message>
        <ShieldAlert className="mx-auto mb-3 h-8 w-8 text-[#c5683e]" aria-hidden="true" />
        <p>هذا القسم مخصص لحسابات الإدارة فقط</p>
        <Link to={p('barista')} className="mt-4 inline-flex rounded-full bg-[#2f805e] px-4 py-2 font-bold text-white">العودة للطلبات</Link>
      </Message>
    )
  }
  if (loading) return <Message>جارِ تحميل إعدادات التوصيل...</Message>
  if (!settings) return <Message>تعذر تحميل إعدادات التوصيل</Message>

  const pinAccuracyText = pinAccuracy === null ? null : `دقة المكان اللي الموبايل بعته: ±${pinAccuracy} متر`
  const pinProblem =
    settings && ((settings.latitude === null) !== (settings.longitude === null))
      ? 'اكتب خط العرض وخط الطول الاتنين، أو سيبهم فاضيين'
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
    <div dir="rtl" className="min-h-screen bg-[#fbfaf6] text-[#20352a]">
      <StaffNav admin role={role} />
      <main className="mx-auto max-w-3xl px-3 pb-28 pt-5 sm:px-6 sm:py-8">
        <div className="mb-4 flex items-start gap-3">
          <span className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-[#eef5f1] text-[#2f805e]">
            <Bike className="h-5 w-5" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <h1 className="font-display text-2xl font-bold">التوصيل</h1>
            <p className="mt-1 text-sm text-[#7c847b]">الطلبات اللي بتيجي من بره المحل: المواعيد، المناطق وأجرتها، والحد الأدنى.</p>
          </div>
        </div>

        {notice && (
          <p className="mb-3 rounded-2xl border border-[#cfe6d8] bg-[#eef7f1] px-3 py-2 text-[13px] font-bold text-[#2f805e]">{notice}</p>
        )}
        {error && (
          <p className="mb-3 rounded-2xl border border-[#f2d4c5] bg-[#fff5f0] px-3 py-2 text-[13px] font-bold text-[#a8552a]">{error}</p>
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
              className="h-11 w-full rounded-xl border border-[#e5ded1] bg-white px-3 text-sm font-bold outline-none focus:border-[#2f805e]"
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
                className="h-11 w-full rounded-xl border border-[#e5ded1] bg-white px-3 text-sm font-bold outline-none focus:border-[#2f805e]"
              />
            </Field>
            <Field label="وقت التوصيل التقريبي">
              <input
                value={settings.estimate}
                onChange={(event) => patch({ estimate: event.target.value })}
                placeholder="30-45 دقيقة"
                className="h-11 w-full rounded-xl border border-[#e5ded1] bg-white px-3 text-sm font-bold outline-none focus:border-[#2f805e]"
              />
            </Field>
          </div>
        </Card>

        <Card title="مكان المحل" hint="كل المسافات بتتحسب من النقطة دي. حرّكها على باب المحل بالظبط.">
          <div className="flex items-center justify-between gap-2 rounded-xl bg-[#fcfbf7] px-3 py-2">
            <span className="min-w-0 text-[11.5px] font-bold leading-5 text-[#667367]">
              {settings.latitude !== null && settings.longitude !== null
                ? <span dir="ltr">{`${settings.latitude}, ${settings.longitude}`}</span>
                : 'مكان المحل مش متحدد لسه'}
            </span>
            <div className="flex shrink-0 items-center gap-1">
              <button
                type="button"
                onClick={useCurrentPlace}
                disabled={locating}
                className="inline-flex items-center gap-1 rounded-full bg-[#2f805e] px-2.5 py-1.5 text-[11px] font-bold text-white disabled:opacity-50"
              >
                <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
                {locating ? 'بيجيب...' : 'مكان المحل دلوقتي'}
              </button>
              {settings.latitude !== null && settings.longitude !== null && (
                <a
                  href={`https://www.google.com/maps/search/?api=1&query=${settings.latitude},${settings.longitude}`}
                  target="_blank"
                  rel="noreferrer"
                  className="rounded-full border border-[#e5ded1] px-2.5 py-1.5 text-[11px] font-bold text-[#526157]"
                >
                  الخريطة
                </a>
              )}
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <Field label="خط العرض">
              <input
                dir="ltr"
                inputMode="decimal"
                value={settings.latitude ?? ''}
                onChange={(event) => patch({ latitude: event.target.value === '' ? null : Number(event.target.value) })}
                placeholder="29.98832"
                className="h-11 w-full rounded-xl border border-[#e5ded1] bg-white px-3 text-sm font-bold outline-none focus:border-[#2f805e]"
              />
            </Field>
            <Field label="خط الطول">
              <input
                dir="ltr"
                inputMode="decimal"
                value={settings.longitude ?? ''}
                onChange={(event) => patch({ longitude: event.target.value === '' ? null : Number(event.target.value) })}
                placeholder="31.14309"
                className="h-11 w-full rounded-xl border border-[#e5ded1] bg-white px-3 text-sm font-bold outline-none focus:border-[#2f805e]"
              />
            </Field>
          </div>
          {locError && <p className="text-[11px] font-bold text-[#a8552a]">{locError}</p>}
          {pinAccuracyText && (
            <p className="text-[11px] font-bold text-[#667367]">{pinAccuracyText}</p>
          )}
          {pinProblem && (
            <p className="text-[11px] font-bold text-[#a8552a]">{pinProblem}</p>
          )}
          {pinMoveKm !== null && pinMoveKm > PIN_MOVE_WARN_KM && (
            <p role="status" className="rounded-xl bg-[#fdf3d8] px-3 py-2 text-[11.5px] font-bold leading-5 text-[#8a5a12]">
              المكان الجديد بعيد عن مكان المحل الحالي بـ {pinMoveKm.toFixed(1)} كم، وكل مناطق التوصيل هتتحسب من المكان الجديد.
              {pinMoveConfirm ? ' دوس «حفظ» تاني لو ده المكان الصح.' : ''}
            </p>
          )}
        </Card>

        <Card title="مواعيد التوصيل" hint="كل يوم له موعده، والجمعة لوحدها زي باقي الأيام.">
          <div className="flex flex-col gap-1.5">
            {WEEK_ORDER.map((day) => {
              const row = hours[String(day)] ?? { open: DEFAULT_OPEN, close: DEFAULT_CLOSE }
              const closed = Boolean(row.closed)
              const isToday = day === todayDow
              return (
                <div
                  key={day}
                  className={`grid grid-cols-[74px_minmax(0,1fr)_auto] items-center gap-2 rounded-xl border px-2.5 py-2 ${isToday ? 'border-[#cfe6d8] bg-[#f4faf6]' : 'border-[#eee7da] bg-white'}`}
                >
                  <span className="text-[13px] font-extrabold">
                    {dayName(day)}
                    {isToday && <span className="ms-1 text-[10px] font-bold text-[#2f805e]">النهارده</span>}
                  </span>
                  {closed ? (
                    <span className="text-[12px] font-bold text-[#a8552a]">مقفول</span>
                  ) : (
                    <span className="flex items-center gap-1" dir="ltr">
                      <input
                        type="time"
                        aria-label={`فتح ${dayName(day)}`}
                        value={row.open ?? DEFAULT_OPEN}
                        onChange={(event) => setDay(day, { open: event.target.value })}
                        className="h-9 w-[86px] rounded-lg border border-[#e5ded1] bg-white px-1 text-[12px] font-bold outline-none focus:border-[#2f805e]"
                      />
                      <span className="text-[11px] text-[#9aa39a]">→</span>
                      <input
                        type="time"
                        aria-label={`قفل ${dayName(day)}`}
                        value={row.close ?? DEFAULT_CLOSE}
                        onChange={(event) => setDay(day, { close: event.target.value })}
                        className="h-9 w-[86px] rounded-lg border border-[#e5ded1] bg-white px-1 text-[12px] font-bold outline-none focus:border-[#2f805e]"
                      />
                    </span>
                  )}
                  <button
                    type="button"
                    role="switch"
                    aria-checked={closed}
                    aria-label={`${dayName(day)} مقفول`}
                    onClick={() => setDay(day, { closed: !closed })}
                    className={`h-7 w-12 shrink-0 rounded-full border p-0.5 transition ${closed ? 'border-[#e8bda8] bg-[#f2d4c5]' : 'border-[#cfe6d8] bg-[#2f805e]'}`}
                  >
                    <span className={`block h-6 w-6 rounded-full bg-white shadow-sm transition ${closed ? 'translate-x-0' : '-translate-x-5'}`} />
                  </button>
                </div>
              )
            })}
          </div>
          <p className="mt-2 text-[11px] leading-5 text-[#8a9187]">المواعيد بتوقيت القاهرة. لو القفل بعد نص الليل، اكتبه زي 02:00 وهو بيتحسب كامتداد لليوم.</p>
        </Card>

        <Card title="المناطق وأجرة التوصيل" hint="كل منطقة ليها أجرتها. الأجرة دي اللي بتتضاف على الطلب.">
          <div className="flex flex-col gap-2">
            {areas.length === 0 && <p className="rounded-xl border border-dashed border-[#ded5c7] px-3 py-6 text-center text-[13px] text-[#7c847b]">مفيش مناطق لسه. ضيف منطقة عشان التوصيل يشتغل.</p>}
            {areas.map((area) => (
              <div key={area.id} className="rounded-xl border border-[#eee7da] bg-white p-2">
                <div className="flex items-center gap-1.5">
                  <input
                    value={area.name}
                    onChange={(event) => updateArea(area.id, { name: event.target.value })}
                    placeholder="اسم المنطقة"
                    aria-label="اسم المنطقة"
                    className="h-10 min-w-0 flex-1 rounded-lg border border-[#e5ded1] px-2 text-[13px] font-bold outline-none focus:border-[#2f805e]"
                  />
                  <button
                    type="button"
                    role="switch"
                    aria-checked={area.active !== false}
                    aria-label={`${area.name || 'المنطقة'} متاحة`}
                    onClick={() => updateArea(area.id, { active: area.active === false })}
                    className={`h-7 w-11 shrink-0 rounded-full border p-0.5 transition ${area.active === false ? 'border-[#e5ded1] bg-[#eee7da]' : 'border-[#cfe6d8] bg-[#2f805e]'}`}
                  >
                    <span className={`block h-6 w-6 rounded-full bg-white shadow-sm transition ${area.active === false ? 'translate-x-0' : '-translate-x-4'}`} />
                  </button>
                  <button
                    type="button"
                    onClick={() => removeArea(area.id)}
                    aria-label={`حذف ${area.name || 'المنطقة'}`}
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[#c5683e] active:scale-90"
                  >
                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
                <div className="mt-1.5 grid grid-cols-2 gap-1.5">
                  <label className="flex items-center gap-1.5 rounded-lg bg-[#fcfbf7] px-2 py-1">
                    <span className="shrink-0 text-[11px] font-bold text-[#667367]">الأجرة</span>
                    <input
                      type="number"
                      inputMode="decimal"
                      min={0}
                      step="0.5"
                      value={area.fee}
                      onChange={(event) => updateArea(area.id, { fee: Number(event.target.value) })}
                      aria-label={`أجرة ${area.name || 'المنطقة'}`}
                      className="h-8 min-w-0 flex-1 rounded-md border border-[#e5ded1] px-1.5 text-center text-[13px] font-bold outline-none focus:border-[#2f805e]"
                    />
                  </label>
                  <label className="flex items-center gap-1.5 rounded-lg bg-[#fcfbf7] px-2 py-1">
                    <span className="shrink-0 text-[11px] font-bold text-[#667367]">لحد كم</span>
                    <input
                      type="number"
                      inputMode="decimal"
                      min={0}
                      step="0.5"
                      value={area.radius_km ?? ''}
                      onChange={(event) => updateArea(area.id, { radius_km: event.target.value === '' ? null : Number(event.target.value) })}
                      placeholder="—"
                      aria-label={`بعد ${area.name || 'المنطقة'} بالكيلومتر`}
                      className="h-8 min-w-0 flex-1 rounded-md border border-[#e5ded1] px-1.5 text-center text-[13px] font-bold outline-none focus:border-[#2f805e]"
                    />
                  </label>
                </div>
              </div>
            ))}
          </div>
          <button
            type="button"
            onClick={addArea}
            className="mt-2 inline-flex min-h-10 items-center gap-1.5 rounded-full border border-[#2f805e] px-3 text-[13px] font-bold text-[#2f805e] active:scale-95"
          >
            <Plus className="h-4 w-4" aria-hidden="true" /> ضيف منطقة
          </button>
          <p className="mt-1 text-[11px] leading-5 text-[#8a9187]">أجرة التوصيل بتتضاف على إجمالي الطلب، وبتتحسب ضمن إيراد الطلب في التقارير.</p>
        </Card>

        <Card title="التغطية" hint="دواير بمقياس واحد من مكان المحل: كل دايرة أجرتها، واللي بره آخر دايرة مفيش توصيل ليه.">
          <CoverageRings hasPin={settings.latitude !== null && settings.longitude !== null} areas={areas} />
          <p className="text-[11px] leading-5 text-[#8a9187]">الطلب من غير لوكيشن بيتحسب بأعلى فئة، والمحل بيظبطها مع العميل في التليفون.</p>
        </Card>

        <Card title="الدفع">
          <SwitchRow
            label="كاش عند الاستلام"
            hint="العميل بيدفع للسواق."
            checked={settings.payment_cash}
            onChange={(value) => patch({ payment_cash: value })}
          />
          <SwitchRow
            label="فودافون كاش"
            hint="بيتحوّل على رقم المحل قبل الخروج."
            checked={settings.payment_vodafone}
            onChange={(value) => patch({ payment_vodafone: value })}
          />
          {settings.payment_vodafone && (
            <Field label="رقم فودافون كاش">
              <input
                dir="ltr"
                inputMode="tel"
                value={settings.vodafone_number}
                onChange={(event) => patch({ vodafone_number: event.target.value })}
                placeholder="01012345678"
                className="h-11 w-full rounded-xl border border-[#e5ded1] bg-white px-3 text-sm font-bold outline-none focus:border-[#2f805e]"
              />
            </Field>
          )}
          {!settings.payment_cash && !settings.payment_vodafone && (
            <p className="text-[12px] font-bold text-[#a8552a]">لازم طريقة دفع واحدة على الأقل، وإلا الطلب مش هيتقبل.</p>
          )}
        </Card>
      </main>

      <div className="fixed inset-x-0 bottom-0 border-t border-[#e8e0d2] bg-white/95 px-3 py-2.5 backdrop-blur sm:px-6">
        <div className="mx-auto flex max-w-3xl items-center gap-2">
          <button
            type="button"
            onClick={() => void handleSave()}
            disabled={saving || !dirty}
            className="inline-flex min-h-12 flex-1 items-center justify-center gap-2 rounded-full bg-[#2f805e] px-4 text-sm font-extrabold text-white active:scale-[0.98] disabled:opacity-40"
          >
            <Save className="h-4 w-4" aria-hidden="true" /> {saving ? 'جارِ الحفظ...' : !dirty ? 'كل حاجة محفوظة' : pinMoveConfirm ? 'أيوة، احفظ المكان الجديد' : 'حفظ إعدادات التوصيل'}
          </button>
        </div>
      </div>
    </div>
  )
}

function Card({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <section className="mb-3 rounded-2xl border border-[#e8e0d2] bg-white p-3 shadow-sm sm:p-4">
      <h2 className="font-bold text-[15px]">{title}</h2>
      {hint && <p className="mt-0.5 mb-2 text-[11px] leading-5 text-[#8a9187]">{hint}</p>}
      <div className={hint ? 'flex flex-col gap-2' : 'mt-2 flex flex-col gap-2'}>{children}</div>
    </section>
  )
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="flex flex-col gap-1">
      <span className="text-[12px] font-bold text-[#667367]">{label}</span>
      {children}
    </label>
  )
}

function SwitchRow({ label, hint, checked, onChange }: { label: string; hint?: string; checked: boolean; onChange: (value: boolean) => void }) {
  return (
    <div className="flex items-center justify-between gap-3 rounded-xl border border-[#eee7da] bg-[#fcfbf7] px-3 py-2.5">
      <div className="min-w-0">
        <p className="text-[13.5px] font-extrabold">{label}</p>
        {hint && <p className="mt-0.5 text-[11px] leading-5 text-[#8a9187]">{hint}</p>}
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        onClick={() => onChange(!checked)}
        className={`h-8 w-14 shrink-0 rounded-full border p-0.5 transition ${checked ? 'border-[#cfe6d8] bg-[#2f805e]' : 'border-[#e5ded1] bg-[#eee7da]'}`}
      >
        <span className={`block h-7 w-7 rounded-full bg-white shadow-sm transition ${checked ? '-translate-x-6' : 'translate-x-0'}`} />
      </button>
    </div>
  )
}

function Message({ children }: { children: ReactNode }) {
  return <div className="flex min-h-screen items-center justify-center bg-[#fbfaf6] px-6 text-center text-sm text-[#667367]"><div>{children}</div></div>
}

/** The light green a ring is filled with, outermost first, so four bands stay
 *  apart on a phone screen without turning into a colour chart. */
const RING_TINTS = ['#eef7f1', '#dcefe4', '#c9e7d7', '#b4dcc8', '#9dd0b7']

/** The shop's coverage as one picture: the pin at the centre and one ring per
 *  distance band, all at the same scale, with the fee that band charges. It draws
 *  from the form, so a fee or a radius moves while the owner edits it. Read-only. */
function CoverageRings({ hasPin, areas }: { hasPin: boolean; areas: DeliveryArea[] }) {
  const bands = areas
    .filter((area) => area.active !== false && Number(area.radius_km ?? 0) > 0)
    .map((area) => ({ id: area.id, name: area.name, fee: Number(area.fee) || 0, km: Number(area.radius_km) }))
    .sort((a, b) => b.km - a.km)
  const namedOnly = areas.filter((area) => area.active !== false && !(Number(area.radius_km ?? 0) > 0))

  if (!hasPin) {
    return <p className="rounded-xl border border-dashed border-[#ded5c7] px-3 py-6 text-center text-[13px] text-[#7c847b]">حدّد مكان المحل فوق الأول، وبعدها التغطية هتترسم هنا.</p>
  }
  if (bands.length === 0) {
    return <p className="rounded-xl border border-dashed border-[#ded5c7] px-3 py-6 text-center text-[13px] text-[#7c847b]">مفيش فئة بمسافة. حدّد «لحد كم» لكل منطقة عشان التغطية تظهر.</p>
  }

  const outer = bands[0].km
  const size = 300
  const mid = size / 2
  const scale = 128 / outer

  return (
    <div className="flex flex-col gap-2">
      <svg
        viewBox={`0 0 ${size} ${size}`}
        className="mx-auto w-full max-w-[300px]"
        role="img"
        aria-label={`تغطية التوصيل من المحل لحد ${outer} كم`}
      >
        {bands.map((band, index) => (
          <circle
            key={band.id}
            cx={mid}
            cy={mid}
            r={band.km * scale}
            fill={RING_TINTS[index % RING_TINTS.length]}
            stroke="#2f805e"
            strokeOpacity={0.3}
            strokeWidth={1}
          />
        ))}
        <circle cx={mid} cy={mid} r={4.5} fill="#2f805e" />
        <text x={mid} y={mid - 10} textAnchor="middle" fontSize="10" fontWeight="700" fill="#2f805e">المحل</text>
      </svg>
      <ul className="flex flex-col gap-1">
        {bands.slice().reverse().map((band, index) => (
          <li key={band.id} className="flex items-center gap-2 rounded-lg bg-[#fcfbf7] px-2 py-1.5">
            <span
              className="h-3.5 w-3.5 shrink-0 rounded-full border border-[#2f805e]/40"
              style={{ backgroundColor: RING_TINTS[(bands.length - 1 - index) % RING_TINTS.length] }}
            />
            <span className="min-w-0 flex-1 truncate text-[12.5px] font-bold">{band.name || `لحد ${band.km} كم`}</span>
            <span className="shrink-0 text-[12.5px] font-extrabold text-[#2f805e]">{band.fee} ج.م</span>
          </li>
        ))}
        <li className="flex items-center gap-2 rounded-lg bg-[#fdf3d8] px-2 py-1.5 text-[#8a5a12]">
          <span className="h-3.5 w-3.5 shrink-0 rounded-full border border-[#c98a2a]" />
          <span className="min-w-0 flex-1 text-[12.5px] font-bold">بره {outer} كم</span>
          <span className="shrink-0 text-[12.5px] font-extrabold">مفيش توصيل</span>
        </li>
      </ul>
      {namedOnly.length > 0 && (
        <p className="text-[11px] leading-5 text-[#8a9187]">
          من غير مسافة، بتتختار بالاسم: {namedOnly.map((area) => `${area.name || 'بدون اسم'} (${Number(area.fee) || 0} ج.م)`).join(' · ')}
        </p>
      )}
    </div>
  )
}
