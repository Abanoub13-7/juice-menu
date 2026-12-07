import { useCallback, useEffect, useState } from 'react'
import { Check } from 'lucide-react'
import { platformShopDetails, platformUpdateShop, type PlatformShopDetails } from '../lib/platform'

/** The editable fields, in the order they are shown, with the label each one carries. */
const FIELDS: { key: keyof PlatformShopDetails; label: string; dir?: 'rtl' | 'ltr'; long?: boolean; placeholder?: string; hint?: string }[] = [
  { key: 'name_ar', label: 'الاسم بالعربي' },
  { key: 'name_en', label: 'الاسم بالإنجليزي', dir: 'ltr' },
  { key: 'description', label: 'الوصف بالعربي', long: true },
  { key: 'description_en', label: 'الوصف بالإنجليزي', dir: 'ltr', long: true },
  { key: 'address', label: 'العنوان بالعربي', long: true },
  { key: 'address_en', label: 'العنوان بالإنجليزي', dir: 'ltr', long: true },
  { key: 'phone', label: 'الموبايل', dir: 'ltr' },
  { key: 'whatsapp', label: 'واتساب', dir: 'ltr' },
  {
    key: 'map_url',
    label: 'رابط اللوكيشن على Google Maps',
    dir: 'ltr',
    placeholder: 'https://maps.google.com/...',
    hint: 'افتح المحل على Google Maps، دوس مشاركة ثم نسخ اللينك، والصقه هنا. لو اللينك فيه إحداثيات بتتسجل لوحدها في خط العرض والطول تحت.',
  },
  { key: 'currency', label: 'العملة', dir: 'ltr', placeholder: 'EGP' },
  { key: 'currency_label', label: 'رمز العملة على المنيو', placeholder: 'ج.م' },
  { key: 'timezone', label: 'المنطقة الزمنية', dir: 'ltr', placeholder: 'Africa/Cairo' },
  { key: 'latitude', label: 'خط العرض', dir: 'ltr', hint: 'بيتسجل لوحده من لينك الخريطة، وتقدر تعدله' },
  { key: 'longitude', label: 'خط الطول', dir: 'ltr', hint: 'بيتسجل لوحده من لينك الخريطة، وتقدر تعدله' },
]

type Draft = Record<string, string>

/** Reads the coordinates out of a Google Maps link, when the link carries them. */
function coordsFromMapUrl(url: string): { lat: string; lng: string } | null {
  const patterns = [
    /@(-?\d{1,3}(?:\.\d+)?),(-?\d{1,3}(?:\.\d+)?)/,
    /[?&](?:q|query|ll|center|destination|daddr)=(-?\d{1,3}(?:\.\d+)?),(-?\d{1,3}(?:\.\d+)?)/,
    /!3d(-?\d{1,3}(?:\.\d+)?)!4d(-?\d{1,3}(?:\.\d+)?)/,
    /\/(-?\d{1,3}(?:\.\d+)?),(-?\d{1,3}(?:\.\d+)?)(?:\/|\?|$)/,
  ]
  for (const pattern of patterns) {
    const match = url.match(pattern)
    if (!match) continue
    const lat = Number(match[1])
    const lng = Number(match[2])
    if (Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180) {
      return { lat: String(lat), lng: String(lng) }
    }
  }
  return null
}

function toDraft(details: PlatformShopDetails): Draft {
  const draft: Draft = {}
  for (const field of FIELDS) {
    const value = details[field.key]
    draft[field.key] = value === null || value === undefined ? '' : String(value)
  }
  return draft
}

/**
 * The shop's own details: names, description, address, phone, currency and the map link,
 * each one in Arabic and English side by side. Saves only what changed.
 */
export default function ShopDetailsForm({ shopId, onSaved }: { shopId: string; onSaved?: () => void }) {
  const [details, setDetails] = useState<PlatformShopDetails | null>(null)
  const [draft, setDraft] = useState<Draft>({})
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    const loaded = await platformShopDetails(shopId)
    setDetails(loaded)
    setDraft(loaded ? toDraft(loaded) : {})
    setLoading(false)
  }, [shopId])

  useEffect(() => { void load() }, [load])

  function setField(key: keyof PlatformShopDetails, value: string) {
    setDraft((current) => {
      const next = { ...current, [key]: value }
      if (key === 'map_url') {
        const coords = coordsFromMapUrl(value)
        if (coords) {
          next.latitude = coords.lat
          next.longitude = coords.lng
        }
      }
      return next
    })
  }

  const changed = details ? FIELDS.filter((field) => draft[field.key] !== toDraft(details)[field.key]) : []
  const dirty = changed.length > 0

  async function save() {
    if (!details || !dirty) return
    setSaving(true)
    setError(null)
    setSaved(false)
    try {
      const patch: Record<string, string> = {}
      for (const field of changed) patch[field.key] = draft[field.key]
      const next = await platformUpdateShop(shopId, patch)
      if (!next) throw new Error('no-result')
      setDetails(next)
      setDraft(toDraft(next))
      setSaved(true)
      window.setTimeout(() => setSaved(false), 2500)
      onSaved?.()
    } catch (err) {
      const message = err instanceof Error ? err.message : ''
      setError(
        /Arabic shop name/i.test(message)
          ? 'الاسم بالعربي مينفعش يبقى فاضي'
          : /field not editable/i.test(message)
            ? 'في خانة مش مسموح بتعديلها'
            : /shop not found/i.test(message)
              ? 'المحل ده مش موجود'
              : 'تعذر الحفظ، جرّب تاني',
      )
    } finally {
      setSaving(false)
    }
  }

  if (loading) {
    return <p className="text-[11px] text-[#7f9a88]">جارِ تحميل بيانات المحل...</p>
  }

  if (!details) {
    return (
      <p className="rounded-xl bg-white/5 px-3 py-2 text-[10px] leading-relaxed text-[#9fb8a8]">
        تعديل بيانات المحل بيشتغل أول ما دالة تعديل بيانات المحل تتطبق على قاعدة البيانات.
      </p>
    )
  }

  return (
    <div>
      <div className="grid gap-2.5">
        {FIELDS.map((field) => (
          <label key={field.key} className="block">
            <span className="mb-1 block text-[11px] font-bold text-[#9fb8a8]">{field.label}</span>
            {field.long ? (
              <textarea
                value={draft[field.key] ?? ''}
                dir={field.dir}
                rows={2}
                placeholder={field.placeholder}
                onChange={(event) => setField(field.key, event.target.value)}
                className="w-full resize-y rounded-xl border border-white/15 bg-white/5 px-3 py-2 text-[16px] md:text-[13px] leading-relaxed text-[#eef6ea] focus:border-[#8ee035] focus:outline-none"
              />
            ) : (
              <input
                value={draft[field.key] ?? ''}
                dir={field.dir}
                placeholder={field.placeholder}
                onChange={(event) => setField(field.key, event.target.value)}
                className="w-full rounded-xl border border-white/15 bg-white/5 px-3 py-2 text-[16px] md:text-[13px] text-[#eef6ea] focus:border-[#8ee035] focus:outline-none"
              />
            )}
            {field.hint && <span className="mt-1 block text-[10px] leading-relaxed text-[#7f9a88]">{field.hint}</span>}
          </label>
        ))}
      </div>

      {error && <p className="mt-2 rounded-xl bg-[#3b1616] px-3 py-2 text-[11px] text-[#ffb4b4]">{error}</p>}

      <div className="mt-3 flex items-center gap-2">
        {/* A button that cannot do anything is not shown at all: with no change the row
            says so in one quiet line instead of a lime button that reads like a dead one. */}
        {dirty ? (
          <button
            type="button"
            onClick={() => void save()}
            disabled={saving}
            className="inline-flex min-h-10 flex-1 items-center justify-center gap-1.5 rounded-full bg-[#8ee035] px-4 text-xs font-bold text-[#07170f] disabled:opacity-40"
          >
            <Check className="h-3.5 w-3.5" aria-hidden="true" />
            {saving ? 'بيتحفظ...' : `حفظ التعديلات (${changed.length})`}
          </button>
        ) : (
          <p className="text-[11px] text-[#7f9a88]">{saving ? 'بيتحفظ...' : 'مفيش تعديلات لسه'}</p>
        )}
        {dirty && !saving && (
          <button
            type="button"
            onClick={() => setDraft(toDraft(details))}
            className="rounded-full border border-white/15 px-3 py-2 text-[11px] font-bold text-[#9fb8a8]"
          >
            رجّع
          </button>
        )}
        {saved && <span className="text-[11px] font-bold text-[#8ee035]">اتحفظ</span>}
      </div>
    </div>
  )
}
