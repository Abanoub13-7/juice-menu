import { useEffect, useMemo, useRef, useState } from 'react'
import type { CSSProperties, ChangeEvent } from 'react'
import { Check, ChevronDown, Palette, Trash2, Upload } from 'lucide-react'
import {
  deleteShopAsset,
  setShopTheme,
  uploadShopAsset,
  type ShopThemeState,
} from '../lib/platform'
import { EDITABLE_TOKENS, THEME_PRESETS, isHexColor, themeStyle, themeVarsFor, varsToHex, withOverrides } from '../lib/theme'
import ColorPicker from './ColorPicker'

interface ShopThemePanelProps {
  shopId: string
  nameAr: string
  theme: ShopThemeState | null
  onSaved: (theme: ShopThemeState) => void
}

/** The overrides as one comparable string, so "unsaved" is exact and order does not matter. */
function overrideKey(map: Record<string, string> | null | undefined): string {
  if (!map) return ''
  return Object.keys(map)
    .sort()
    .map((key) => `${key}=${map[key].toLowerCase()}`)
    .join(',')
}

// A phone photo is routinely 5-8 MB. It is shrunk before it is stored, so the limit here
// only guards against a file the browser would choke on, not against a big camera picture.
const MAX_BYTES = 25 * 1024 * 1024
// The storage bucket takes the three raster types only. An SVG can carry script and a
// public object is served as its own document, so it is refused on the server too.
const ACCEPT = 'image/png,image/webp,image/jpeg'

/**
 * The look of one shop, set from the dashboard: one colour, a logo and a cover.
 *
 * The colour is any colour he picks - there is no fixed set. The rest of the palette is
 * derived from it (see src/lib/theme.ts) and shown below the picker, so what he sees here
 * is what the customer menu will use.
 */
export default function ShopThemePanel({ shopId, nameAr, theme, onSaved }: ShopThemePanelProps) {
  const [color, setColor] = useState(theme?.brand_color ?? '')
  const [overrides, setOverrides] = useState<Record<string, string>>(() => ({ ...(theme?.theme_overrides ?? {}) }))
  // which colour the picker is open for: 'seed' for the shop colour, a token key for a swatch
  const [picker, setPicker] = useState<{ key: string; title: string; value: string } | null>(null)
  const [showPresets, setShowPresets] = useState(false)
  const [showTokens, setShowTokens] = useState(false)
  const [logo, setLogo] = useState<string | null>(theme?.logo_url ?? null)
  const [cover, setCover] = useState<string | null>(theme?.cover_url ?? null)
  const [saving, setSaving] = useState(false)
  const [uploading, setUploading] = useState<'logo' | 'cover' | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const logoInput = useRef<HTMLInputElement | null>(null)
  const coverInput = useRef<HTMLInputElement | null>(null)

  // the colour he picked fills every token in; the tokens he set himself sit on top of it
  const derived = useMemo(() => themeVarsFor(isHexColor(color) ? color : null), [color])
  const palette = useMemo(() => withOverrides(derived, overrides), [derived, overrides])
  const dirty =
    (isHexColor(color) ? color.toLowerCase() : null) !== (theme?.brand_color ?? null) ||
    logo !== (theme?.logo_url ?? null) ||
    cover !== (theme?.cover_url ?? null) ||
    overrideKey(overrides) !== overrideKey(theme?.theme_overrides)

  // A change that is only on this screen is not a change to the shop. If he closes the tab
  // or walks to another page with the save bar still showing, the browser asks once first.
  useEffect(() => {
    if (!dirty) return
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault()
      event.returnValue = ''
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])

  async function pick(kind: 'logo' | 'cover', event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    setError(null)
    setNotice(null)
    if (file.size > MAX_BYTES) {
      setError('الصورة أكبر من 25 ميجا. جرّب صورة أصغر.')
      return
    }
    setUploading(kind)
    try {
      // The shrink happens inside uploadShopAsset, so every path that stores a picture
      // gets the same small file, and the original is kept beside it.
      const url = await uploadShopAsset(shopId, kind, file)
      if (kind === 'logo') setLogo(url)
      else setCover(url)
    } catch (uploadError) {
      setError(`الرفع فشل: ${(uploadError as Error).message}`)
    } finally {
      setUploading(null)
    }
  }

  async function save() {
    setSaving(true)
    setError(null)
    setNotice(null)
    const previousLogo = theme?.logo_url ?? null
    const previousCover = theme?.cover_url ?? null
    try {
      const saved = await setShopTheme(
        shopId,
        isHexColor(color) ? color : null,
        logo,
        cover,
        Object.keys(overrides).length ? overrides : null,
      )
      onSaved(saved)
      setNotice('اتحفظ. المنيو بقى بالشكل ده.')
      if (previousLogo && previousLogo !== saved.logo_url) void deleteShopAsset(previousLogo)
      if (previousCover && previousCover !== saved.cover_url) void deleteShopAsset(previousCover)
    } catch (saveError) {
      setError(`الحفظ فشل: ${(saveError as Error).message}`)
    } finally {
      setSaving(false)
    }
  }

  function resetAll() {
    setColor('')
    setLogo(null)
    setCover(null)
    setOverrides({})
    setNotice(null)
    setError(null)
  }

  return (
    <div className={dirty ? 'pb-28' : undefined}>
      {/* the colour */}
      <div className="flex items-center gap-2">
        <button
          type="button"
          aria-label="لون المحل"
          onClick={() =>
            setPicker({ key: 'seed', title: 'لون المحل', value: isHexColor(color) ? color : '#2f805e' })
          }
          className="h-10 w-12 shrink-0 rounded-lg border border-white/15 bg-white/5 p-1"
        >
          <span
            className="block h-full w-full rounded"
            style={{ backgroundColor: isHexColor(color) ? color : '#2f805e' }}
          />
        </button>
        <input
          dir="ltr"
          aria-label="كود اللون"
          value={color}
          placeholder="#2f805e"
          onChange={(event) => setColor(event.target.value.trim())}
          className="min-w-0 flex-1 rounded-lg border border-white/15 bg-white/5 px-2 py-2 text-[16px] md:text-xs text-[#eef6ea] focus:border-[#8ee035] focus:outline-none"
        />
        <button
          type="button"
          onClick={() => setColor('')}
          className="shrink-0 rounded-lg border border-white/15 bg-white/5 px-2 py-2 text-[10px] font-bold text-[#9fb8a8]"
        >
          الافتراضي
        </button>
      </div>
      {color && !isHexColor(color) && (
        <p className="mt-1 text-[10px] font-bold text-[#ffb4b4]">اللون لازم يكون ٦ حروف زي ‎#2f805e</p>
      )}

      {/* ready-made palettes. One tap fills the whole panel; after that every swatch below is
          still his to change, and المشتق gives any of them back to the derived palette. */}
      <button
        type="button"
        aria-expanded={showPresets}
        onClick={() => setShowPresets((value) => !value)}
        className="mt-3 flex w-full items-center justify-between gap-2 rounded-xl border border-white/15 bg-white/5 px-3 py-2.5 text-right"
      >
        <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-[#eef6ea]">
          <Palette className="h-3.5 w-3.5 text-[#8ee035]" aria-hidden="true" />
          اقتراحات ألوان جاهزة
        </span>
        <ChevronDown
          className={`h-3.5 w-3.5 shrink-0 text-[#7f9a88] transition-transform ${showPresets ? 'rotate-180' : ''}`}
          aria-hidden="true"
        />
      </button>
      {showPresets && (
      <div className="mt-1.5 grid grid-cols-3 gap-1.5">
        {THEME_PRESETS.map((preset) => {
          const vars = themeVarsFor(preset.brand, preset.overrides)
          const active = isHexColor(color) && color.toLowerCase() === preset.brand.toLowerCase()
          return (
            <button
              key={preset.id}
              type="button"
              onClick={() => {
                setColor(preset.brand)
                setOverrides({ ...(preset.overrides ?? {}) })
                setNotice(null)
                setError(null)
              }}
              className={
                'rounded-xl border px-1.5 py-1.5 ' +
                (active ? 'border-[#2f805e] bg-[#eef6f1]' : 'border-white/15 bg-white/5')
              }
            >
              <span className="flex justify-center gap-0.5">
                {['brand', 'brand-29', 'accent', 'paper'].map((key) => (
                  <span
                    key={key}
                    className="h-3.5 w-3.5 rounded-full border border-black/5"
                    style={{ backgroundColor: varsToHex(vars[key]) }}
                  />
                ))}
              </span>
              <span className="mt-1 block text-[9px] font-bold leading-tight text-[#eef6ea]">{preset.label}</span>
            </button>
          )
        })}
      </div>

      )}

      {/* every swatch is his to set. The picked colour fills them in; a swatch he changes keeps
          his colour until he taps المشتق on it, which hands it back to the derived palette. */}
      <button
        type="button"
        aria-expanded={showTokens}
        onClick={() => setShowTokens((value) => !value)}
        className="mt-2 flex w-full items-center justify-between gap-2 rounded-xl border border-white/15 bg-white/5 px-3 py-2.5 text-right"
      >
        <span className="text-[11px] font-bold text-[#eef6ea]">الألوان الفرعية</span>
        <span className="inline-flex items-center gap-1.5">
          <span className="text-[10px] text-[#7f9a88]">تعديل كل لون لوحده</span>
          <ChevronDown
            className={`h-3.5 w-3.5 shrink-0 text-[#7f9a88] transition-transform ${showTokens ? 'rotate-180' : ''}`}
            aria-hidden="true"
          />
        </span>
      </button>
      {showTokens && (
      <div className="mt-1.5 grid grid-cols-2 gap-1">
        {EDITABLE_TOKENS.map((token) => {
          const own = overrides[token.key]
          return (
            <div key={token.key} className="flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-1.5 py-1">
              <button
                type="button"
                aria-label={token.label}
                onClick={() =>
                  setPicker({ key: token.key, title: token.label, value: own ?? varsToHex(derived[token.key]) })
                }
                className="h-6 w-7 shrink-0 rounded border border-white/15 bg-white/5 p-0.5"
              >
                <span
                  className="block h-full w-full rounded-sm"
                  style={{ backgroundColor: own ?? varsToHex(derived[token.key]) }}
                />
              </button>
              <span className="min-w-0 flex-1 truncate text-[10px] font-bold text-[#eef6ea]">{token.label}</span>
              {own ? (
                <button
                  type="button"
                  onClick={() =>
                    setOverrides((prev) => {
                      const next = { ...prev }
                      delete next[token.key]
                      return next
                    })
                  }
                  className="shrink-0 text-[9px] font-bold text-[#8ee035] underline"
                >
                  المشتق
                </button>
              ) : (
                <span className="shrink-0 text-[9px] text-[#7f9a88]">مشتق</span>
              )}
            </div>
          )
        })}
      </div>

      )}

      {/* a small piece of the real menu, in the picked palette */}
      <div style={themeStyle(palette) as CSSProperties} className="mt-2 overflow-hidden rounded-xl border border-black/5">
        <div className="bg-brand px-3 py-2.5 text-on-brand">
          <p className="font-display text-xs font-bold">طعم الفاكهة على أصوله</p>
          <span className="mt-1.5 inline-block rounded-full bg-accent px-2 py-0.5 text-[9px] font-extrabold text-on-accent">
            تصفح المنيو
          </span>
        </div>
        <div className="bg-paper px-3 py-2">
          <p className="text-[10px] text-ink">عصير مانجا</p>
          <p className="text-[10px] font-bold text-brand-strong">٢٥ ج.م</p>
        </div>
      </div>

      {/* the logo */}
      <div className="mt-3 flex items-center gap-2">
        <div className="flex h-12 w-20 shrink-0 items-center justify-center rounded-lg border border-dashed border-white/15 bg-white/5 px-1">
          {logo ? (
            <img src={logo} alt={`لوجو ${nameAr}`} className="max-h-10 w-auto max-w-full object-contain" />
          ) : (
            <span className="text-[9px] text-[#7f9a88]">اللوجو الأصلي</span>
          )}
        </div>
        <div className="min-w-0 flex-1">
          <button
            type="button"
            onClick={() => logoInput.current?.click()}
            disabled={uploading !== null}
            className="inline-flex min-h-8 items-center gap-1 rounded-full border border-white/15 px-2.5 text-[10px] font-bold text-[#8ee035] disabled:opacity-50"
          >
            <Upload className="h-3 w-3" aria-hidden="true" />
            {uploading === 'logo' ? 'بيرفع...' : logo ? 'تغيير اللوجو' : 'رفع لوجو'}
          </button>
          {logo && (
            <button
              type="button"
              onClick={() => setLogo(null)}
              className="ms-1 inline-flex min-h-8 items-center gap-1 rounded-full border border-white/15 px-2 text-[10px] font-bold text-[#ffb4b4]"
            >
              <Trash2 className="h-3 w-3" aria-hidden="true" />
              شيل
            </button>
          )}
          <p className="mt-1 text-[9px] leading-relaxed text-[#7f9a88]">PNG أو SVG من غير خلفية، لحد ٣ ميجا</p>
        </div>
        <input ref={logoInput} type="file" accept={ACCEPT} className="hidden" onChange={(event) => void pick('logo', event)} />
      </div>

      {/* the cover */}
      <div className="mt-2 flex items-center gap-2">
        <div className="flex h-12 w-20 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-dashed border-white/15 bg-white/5">
          {cover ? (
            <img src={cover} alt={`غلاف ${nameAr}`} className="h-full w-full object-cover" />
          ) : (
            <span className="text-[9px] text-[#7f9a88]">مفيش غلاف</span>
          )}
        </div>
        <div className="min-w-0 flex-1">
          <button
            type="button"
            onClick={() => coverInput.current?.click()}
            disabled={uploading !== null}
            className="inline-flex min-h-8 items-center gap-1 rounded-full border border-white/15 px-2.5 text-[10px] font-bold text-[#8ee035] disabled:opacity-50"
          >
            <Upload className="h-3 w-3" aria-hidden="true" />
            {uploading === 'cover' ? 'بيرفع...' : cover ? 'تغيير الغلاف' : 'رفع غلاف'}
          </button>
          {cover && (
            <button
              type="button"
              onClick={() => setCover(null)}
              className="ms-1 inline-flex min-h-8 items-center gap-1 rounded-full border border-white/15 px-2 text-[10px] font-bold text-[#ffb4b4]"
            >
              <Trash2 className="h-3 w-3" aria-hidden="true" />
              شيل
            </button>
          )}
          <p className="mt-1 text-[9px] leading-relaxed text-[#7f9a88]">صورة عرضية، بتظهر على الموبايل والكمبيوتر</p>
        </div>
        <input ref={coverInput} type="file" accept={ACCEPT} className="hidden" onChange={(event) => void pick('cover', event)} />
      </div>

      {dirty ? (
        <p className="mt-3 text-[10px] font-bold leading-4 text-[#ffb4b4]">
          فيه تغييرات لسه ما اتحفظتش — زرار الحفظ في الشريط اللي تحت.
        </p>
      ) : (
        <p className="mt-3 text-[11px] text-[#7f9a88]">{uploading !== null ? 'بيرفع الصورة...' : 'المظهر المحفوظ هو اللي على المنيو دلوقتي.'}</p>
      )}

      {notice && (
        <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 rounded-lg border border-[#8ee035]/40 bg-[#8ee035]/10 px-2.5 py-2">
          <p className="text-[10px] font-bold text-[#8ee035]">{notice}</p>
          <a
            href={`/s/${shopId}`}
            target="_blank"
            rel="noreferrer"
            className="text-[10px] font-bold text-[#eef6ea] underline decoration-[#8ee035]/60"
          >
            افتح المنيو وشوفه
          </a>
        </div>
      )}
      {error && <p className="mt-1 text-[10px] font-bold text-[#ffb4b4]">{error}</p>}

      {/* The save sits on the screen, not at the bottom of a long panel: the moment anything
          here changes it is one tap away, and it goes away by itself once the shop is saved. */}
      {dirty && (
        <div
          dir="rtl"
          className="fixed inset-x-0 bottom-0 z-40 border-t border-white/10 bg-[#07170f]/95 px-3 pb-[calc(0.7rem+env(safe-area-inset-bottom))] pt-2.5 shadow-[0_-10px_30px_rgba(0,0,0,0.45)] backdrop-blur"
        >
          <div className="mx-auto flex max-w-3xl items-center gap-2">
            <span className="min-w-0 flex-1 text-[10px] font-bold leading-4 text-[#ffb4b4]">تغييرات مش متحفظة</span>
            <button
              type="button"
              onClick={resetAll}
              disabled={saving}
              className="shrink-0 rounded-full border border-white/15 px-3 py-2 text-[10px] font-bold text-[#9fb8a8] disabled:opacity-50"
            >
              رجّع الأصلي
            </button>
            <button
              type="button"
              onClick={() => void save()}
              disabled={saving || uploading !== null}
              className="inline-flex min-h-10 shrink-0 items-center justify-center gap-1.5 rounded-full bg-[#8ee035] px-4 text-[11px] font-bold text-[#07170f] disabled:opacity-50"
            >
              <Check className="h-3.5 w-3.5" aria-hidden="true" />
              {saving ? 'بيحفظ...' : 'احفظ المظهر'}
            </button>
          </div>
        </div>
      )}

      <ColorPicker
        open={picker !== null}
        title={picker ? picker.title : ''}
        value={picker?.value ?? '#2f805e'}
        onCancel={() => setPicker(null)}
        onConfirm={(hex) => {
          if (!picker) return
          if (picker.key === 'seed') setColor(hex)
          else setOverrides((prev) => ({ ...prev, [picker.key]: hex }))
          setPicker(null)
        }}
      />
    </div>
  )
}
