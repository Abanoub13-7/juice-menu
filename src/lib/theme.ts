/**
 * The shop's palette.
 *
 * Every colour in the customer menu is a CSS variable. The variables default to the
 * built-in palette (generated into :root in index.css), so a shop that sets nothing looks
 * exactly as it always did - the default values are the same colours the components used
 * before theming. When the platform admin picks a colour for a shop, this file derives the
 * whole set from that one colour: the hover shade, the darker shades used for headings and
 * the hero, the pale tints used for section backgrounds and borders, the warm accent, and
 * whether text on the colour should be white or dark. Only the picked colour is stored.
 */

export type ThemeVars = Record<string, string>

/** The colour of the built-in design. A shop with no brand_color keeps it. */
export const DEFAULT_BRAND = '#2f805e'

interface TokenSpec {
  key: string
  hex: string
  /** how the token moves when the shop picks its own colour */
  family: 'brand' | 'brandstrong' | 'onbrand' | 'onhero' | 'frame' | 'ink' | 'muted' | 'accent' | 'accentink' | 'paper' | 'hero'
}

const TOKENS: TokenSpec[] = [
  { key: 'accent', hex: '#f29a4a', family: 'accent' },
  { key: 'accent-51', hex: '#c5683e', family: 'accent' },
  { key: 'accent-67', hex: '#f5aa63', family: 'accent' },
  { key: 'accent-73', hex: '#f4d77e', family: 'accent' },
  { key: 'accent-74', hex: '#fbd27d', family: 'accent' },
  { key: 'accent-80', hex: '#f7d4a0', family: 'accent' },
  { key: 'accent-84', hex: '#f1dfbd', family: 'accent' },
  { key: 'accent-93', hex: '#fff3dd', family: 'accent' },
  { key: 'accent-94', hex: '#fdf1e3', family: 'accent' },
  { key: 'accent-95', hex: '#fff0e7', family: 'accent' },
  { key: 'accent-96', hex: '#fff8e9', family: 'accent' },
  { key: 'accent-98', hex: '#fffdf6', family: 'accent' },
  { key: 'accent-98b', hex: '#fdfcf9', family: 'accent' },
  { key: 'accent-98bb', hex: '#fffdf5', family: 'accent' },
  { key: 'accent-99', hex: '#fffdfa', family: 'accent' },
  { key: 'accent-ink', hex: '#a86028', family: 'accentink' },
  { key: 'accent-ink-36', hex: '#956322', family: 'accentink' },
  { key: 'accent-ink-38', hex: '#a45e1e', family: 'accentink' },
  { key: 'accent-ink-42', hex: '#9b6a3c', family: 'accentink' },
  { key: 'accent-ink-44', hex: '#b4762a', family: 'accentink' },
  { key: 'on-accent', hex: '#392313', family: 'accentink' },
  { key: 'brand', hex: '#2f805e', family: 'brand' },
  // the hero panel is a surface: it is the brand colour in the built-in design, and a neutral
  // panel once a shop picks its own colour
  { key: 'hero', hex: '#2f805e', family: 'hero' },
  // text that sits on the hero panel. The panel is always the dark end of the palette, so this
  // is white even when the brand colour itself is light enough to need dark text on it.
  { key: 'on-hero', hex: '#ffffff', family: 'onhero' },
  { key: 'brand-17', hex: '#183e30', family: 'brand' },
  { key: 'brand-19', hex: '#174b38', family: 'brand' },
  { key: 'brand-24', hex: '#205a41', family: 'brand' },
  { key: 'brand-29', hex: '#276d4f', family: 'brand' },
  { key: 'brand-34', hex: '#397454', family: 'brand' },
  { key: 'brand-78', hex: '#b7d5c2', family: 'brand' },
  { key: 'brand-82', hex: '#bfe2ca', family: 'brand' },
  { key: 'brand-88', hex: '#d9e8dc', family: 'brand' },
  { key: 'brand-89', hex: '#dce8dc', family: 'brand' },
  { key: 'brand-92', hex: '#e3f2e8', family: 'brand' },
  { key: 'brand-92b', hex: '#e9efe8', family: 'brand' },
  { key: 'brand-92bb', hex: '#e4f3e9', family: 'brand' },
  { key: 'brand-93', hex: '#e7f3eb', family: 'brand' },
  { key: 'brand-93b', hex: '#eaf3e9', family: 'brand' },
  { key: 'brand-94', hex: '#eaf5ee', family: 'brand' },
  { key: 'brand-94b', hex: '#eaf4ed', family: 'brand' },
  { key: 'brand-96', hex: '#f2faf3', family: 'brand' },
  { key: 'brand-98', hex: '#f7fbf8', family: 'brand' },
  { key: 'brand-strong', hex: '#2f805e', family: 'brandstrong' },
  { key: 'frame', hex: '#0a3d33', family: 'frame' },
  { key: 'ink', hex: '#20352a', family: 'ink' },
  { key: 'muted', hex: '#687268', family: 'muted' },
  { key: 'muted-35', hex: '#526157', family: 'muted' },
  { key: 'muted-36', hex: '#52665a', family: 'muted' },
  { key: 'muted-40', hex: '#5f6c61', family: 'muted' },
  { key: 'muted-42', hex: '#657266', family: 'muted' },
  { key: 'muted-43', hex: '#667367', family: 'muted' },
  { key: 'muted-43b', hex: '#64756a', family: 'muted' },
  { key: 'muted-43bb', hex: '#64766b', family: 'muted' },
  { key: 'muted-47', hex: '#718176', family: 'muted' },
  { key: 'muted-50', hex: '#687268', family: 'muted' },
  { key: 'muted-55', hex: '#687268', family: 'muted' },
  { key: 'muted-55b', hex: '#8a9088', family: 'muted' },
  { key: 'muted-61', hex: '#9aa198', family: 'muted' },
  { key: 'muted-64', hex: '#a0a69e', family: 'muted' },
  { key: 'on-brand', hex: '#ffffff', family: 'onbrand' },
  { key: 'line', hex: '#e8e0d2', family: 'paper' },
  { key: 'line-81', hex: '#d7d2c8', family: 'paper' },
  { key: 'line-83', hex: '#ded5c7', family: 'paper' },
  { key: 'line-85', hex: '#dedbd3', family: 'paper' },
  { key: 'line-86', hex: '#e5ded1', family: 'paper' },
  { key: 'line-86b', hex: '#e6dfd3', family: 'paper' },
  { key: 'line-88', hex: '#e8e5d8', family: 'paper' },
  { key: 'paper', hex: '#fbfaf6', family: 'paper' },
  { key: 'paper-90', hex: '#eee8dd', family: 'paper' },
  { key: 'paper-91', hex: '#f0eadf', family: 'paper' },
  { key: 'paper-92', hex: '#f0ece4', family: 'paper' },
  { key: 'paper-92b', hex: '#f0eee7', family: 'paper' },
  { key: 'paper-93', hex: '#f3f0e8', family: 'paper' },
  { key: 'paper-93b', hex: '#f4efe5', family: 'paper' },
  { key: 'paper-93bb', hex: '#f0eee9', family: 'paper' },
  { key: 'paper-95', hex: '#f7f3eb', family: 'paper' },
  { key: 'paper-95b', hex: '#f7f7ef', family: 'paper' },
  { key: 'paper-95bb', hex: '#f6f8ef', family: 'paper' },
  { key: 'paper-97', hex: '#faf8f3', family: 'paper' }
]

type Rgb = [number, number, number]

export function isHexColor(value: string | null | undefined): value is string {
  return typeof value === 'string' && /^#[0-9a-fA-F]{6}$/.test(value.trim())
}

function hexToRgb(hex: string): Rgb {
  const clean = hex.replace('#', '')
  return [parseInt(clean.slice(0, 2), 16), parseInt(clean.slice(2, 4), 16), parseInt(clean.slice(4, 6), 16)]
}

function triple(rgb: Rgb): string {
  return `${Math.round(rgb[0])} ${Math.round(rgb[1])} ${Math.round(rgb[2])}`
}

function clamp(value: number, low: number, high: number): number {
  return Math.min(high, Math.max(low, value))
}

/** h in degrees, s and l in percent. */
function rgbToHsl([r, g, b]: Rgb): [number, number, number] {
  const rn = r / 255
  const gn = g / 255
  const bn = b / 255
  const max = Math.max(rn, gn, bn)
  const min = Math.min(rn, gn, bn)
  const l = (max + min) / 2
  if (max === min) return [0, 0, l * 100]
  const d = max - min
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min)
  let h: number
  if (max === rn) h = ((gn - bn) / d + (gn < bn ? 6 : 0)) / 6
  else if (max === gn) h = ((bn - rn) / d + 2) / 6
  else h = ((rn - gn) / d + 4) / 6
  return [h * 360, s * 100, l * 100]
}

function hslToRgb(h: number, s: number, l: number): Rgb {
  const hue = (((h % 360) + 360) % 360) / 360
  const sat = clamp(s, 0, 100) / 100
  const light = clamp(l, 0, 100) / 100
  if (sat === 0) {
    const value = light * 255
    return [value, value, value]
  }
  const q = light < 0.5 ? light * (1 + sat) : light + sat - light * sat
  const p = 2 * light - q
  const channel = (t: number) => {
    let temp = t
    if (temp < 0) temp += 1
    if (temp > 1) temp -= 1
    if (temp < 1 / 6) return p + (q - p) * 6 * temp
    if (temp < 1 / 2) return q
    if (temp < 2 / 3) return p + (q - p) * (2 / 3 - temp) * 6
    return p
  }
  return [channel(hue + 1 / 3) * 255, channel(hue) * 255, channel(hue - 1 / 3) * 255]
}

function luminance([r, g, b]: Rgb): number {
  const lin = (value: number) => {
    const c = value / 255
    return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)
  }
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b)
}

/** WCAG contrast ratio, 1 to 21. */
export function contrastRatio(a: Rgb, b: Rgb): number {
  const first = luminance(a)
  const second = luminance(b)
  return (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05)
}

const WHITE: Rgb = [255, 255, 255]

/** The built-in palette: the exact colours the components used before theming. */
export const DEFAULT_VARS: ThemeVars = Object.fromEntries(
  TOKENS.map((token) => [token.key, triple(hexToRgb(token.hex))]),
)

// where the built-in brand sits, so every other shade keeps its distance from it
const BASE_HUE = 155
const BASE_SAT = 46.3
const BASE_LIGHT = 34.3
// the warm accent the built-in design uses for its call to action
const ACCENT_HUE = 29

/**
 * The whole palette from one colour.
 *
 * Two things are deliberate: the picked colour is used exactly as picked for the main
 * surfaces, and where the same colour is used as text on a white card it is darkened only
 * as much as it needs to stay readable. Text placed on top of the colour switches to dark
 * instead of white when white would not read.
 */
export function paletteFromBrand(hex: string): ThemeVars {
  const [h, s, l] = rgbToHsl(hexToRgb(hex))
  const vars: ThemeVars = {}

  for (const token of TOKENS) {
    // the colour he picked is used exactly as picked, never re-derived
    if (token.key === 'brand') {
      vars.brand = triple(hexToRgb(hex))
      continue
    }
    const [tokenHue, tokenSat, tokenLight] = rgbToHsl(hexToRgb(token.hex))
    let hue = h
    let sat = tokenSat
    let light = tokenLight

    switch (token.family) {
      case 'brand': {
        // keep each shade's distance from the base brand colour
        hue = h + (tokenHue - BASE_HUE)
        sat = clamp(tokenSat * (0.35 + 0.65 * (s / BASE_SAT)), 3, 100)
        light = clamp(tokenLight + (l - BASE_LIGHT), 3, 99)
        // The pale shades are card and section surfaces, not brand moments. Left as tints of
        // a strong colour they turned every card into a coloured card, so they stay a warm
        // neutral and the colour is left to the accents: buttons, prices, active borders.
        if (light >= 78) sat = Math.min(sat, light >= 88 ? 6 : 11)
        break
      }
      case 'ink':
        // body text stays a neutral dark. Taking the brand's hue turned every heading and
        // every line of text maroon as soon as the shop picked a strong colour.
        hue = tokenHue
        sat = Math.min(tokenSat, 12)
        break
      case 'muted':
        hue = tokenHue
        sat = Math.min(tokenSat, 6)
        break
      case 'accent':
        // the accent stays warm whatever the brand is: an orange next to a blue brand reads
        // as a button, a violet next to it reads as a mistake
        hue = ACCENT_HUE
        sat = clamp(s, 55, 92)
        break
      case 'accentink':
        hue = ACCENT_HUE
        sat = clamp(s, 40, 70)
        break
      case 'paper':
        // the page and the cards stay the same warm neutral whatever the brand is
        hue = tokenHue
        sat = Math.min(tokenSat, 34)
        break
      case 'hero':
        // a surface, not a brand moment: a trace of the shop's hue at low saturation, dark
        // enough to keep the white text on it readable
        sat = Math.min(sat, 12)
        light = 18
        break
      case 'frame':
        hue = tokenHue
        sat = Math.min(sat, 8)
        light = 16
        break
      case 'brandstrong':
      case 'onbrand':
      case 'onhero':
        continue
    }
    vars[token.key] = triple(hslToRgb(hue, sat, light))
  }

  // the brand colour as text on a white card: darkened only until white next to it reads
  let strongLight = l
  while (strongLight > 16 && contrastRatio(hslToRgb(h, s, strongLight), WHITE) < 4.5) {
    strongLight -= 1.5
  }
  vars['brand-strong'] = triple(hslToRgb(h, s, strongLight))

  // the text that goes on the hero panel: judged against the panel's own darkness, not the
  // brand colour's, because the panel is the darkened shade and a mid-light brand would
  // otherwise put dark text on a dark panel
  const heroSurface = hslToRgb(h, Math.min(s, 12), 18)
  vars['on-hero'] = triple(contrastRatio(heroSurface, WHITE) >= 4.5 ? WHITE : hslToRgb(h, clamp(s, 0, 30), 12))

  // Muted text is a label or a hint someone reads, not decoration, so every muted step has
  // to clear 4.5:1 on the paper it sits on. These steps are derived from the brand hue, so
  // the clamp belongs here and not on one label at a time.
  const [pr, pg, pb] = (vars.paper ?? '251 250 246').split(' ').map(Number)
  const paperRgb: Rgb = [pr, pg, pb]
  for (const token of TOKENS) {
    if (token.family !== 'muted') continue
    const value = vars[token.key]
    if (!value) continue
    const [mr, mg, mb] = value.split(' ').map(Number)
    const [mh, ms, ml] = rgbToHsl([mr, mg, mb] as Rgb)
    let light2 = ml
    while (light2 > 4 && contrastRatio(hslToRgb(mh, ms, light2), paperRgb) < 4.5) light2 -= 1.5
    vars[token.key] = triple(hslToRgb(mh, ms, light2))
  }

  // the text that goes on top of the brand colour
  vars['on-brand'] = triple(
    contrastRatio(hslToRgb(h, s, l), WHITE) >= 4.5 ? WHITE : hslToRgb(h, clamp(s, 0, 30), 12),
  )

  return vars
}

/**
 * The tokens the platform admin may set by hand, in the order the panel shows them. These
 * are the swatches he sees; everything else keeps following the seed colour.
 */
export const EDITABLE_TOKENS: { key: string; label: string }[] = [
  { key: 'brand-29', label: 'أغمق' },
  { key: 'brand-17', label: 'غامق جدًا' },
  { key: 'brand-94', label: 'فاتح' },
  { key: 'brand-82', label: 'حدود' },
  { key: 'ink', label: 'النص' },
  { key: 'accent', label: 'التمييز' },
  { key: 'accent-74', label: 'تمييز فاتح' },
  { key: 'paper', label: 'الخلفية' },
  { key: 'line', label: 'الفواصل' },
  { key: 'frame', label: 'الإطار' },
]

const EDITABLE_KEYS = new Set(EDITABLE_TOKENS.map((token) => token.key))

/**
 * Ready-made palettes for the dashboard: one tap fills the whole panel, and every token
 * stays his to change afterwards. Each is a seed colour, so the rest of the palette is
 * derived exactly as it is for a hand-picked colour; a preset only carries explicit tokens
 * when it needs something the derivation cannot express.
 */
export interface ThemePreset {
  id: string
  label: string
  brand: string
  overrides?: Record<string, string>
}

export const THEME_PRESETS: ThemePreset[] = [
  { id: 'fresh', label: 'أخضر طازة', brand: '#2f805e' },
  { id: 'sunset', label: 'برتقالي غروب', brand: '#d2691e' },
  { id: 'berry', label: 'توت أحمر', brand: '#9b1c31' },
  { id: 'sea', label: 'أزرق بحر', brand: '#1e5f9e' },
  { id: 'grape', label: 'عنبي', brand: '#6d3fbf' },
  { id: 'sand', label: 'رملي دافي', brand: '#a8763e' },
]

export type ThemeOverrides = Record<string, string> | null | undefined

/**
 * The palette with the admin's own colours laid over the derived ones. Only known tokens
 * with a real hex value are taken, so a stale or hand-edited row can never break the menu,
 * and the tokens left out keep following the seed colour.
 */
export function withOverrides(vars: ThemeVars, overrides: ThemeOverrides): ThemeVars {
  if (!overrides) return vars
  const next: ThemeVars = { ...vars }
  for (const [key, value] of Object.entries(overrides)) {
    if (!EDITABLE_KEYS.has(key) || !isHexColor(value)) continue
    next[key] = triple(hexToRgb(value))
  }
  return next
}

/** The palette a shop should render with: its own colour, its own tokens, or the built-in one. */
export function themeVarsFor(brandColor: string | null | undefined, overrides?: ThemeOverrides): ThemeVars {
  const base = isHexColor(brandColor) ? paletteFromBrand(brandColor) : DEFAULT_VARS
  return withOverrides(base, overrides)
}

/** The variables as inline style, for a wrapper element. */
export function themeStyle(vars: ThemeVars): Record<string, string> {
  const style: Record<string, string> = {}
  for (const [key, value] of Object.entries(vars)) style[`--${key}`] = value
  style['--brand-glow'] = `rgb(${vars.hero} / 0.2)`
  return style
}

/** Writes the palette onto <html>, so the page background and any portal inherit it too. */
export function applyThemeToDocument(vars: ThemeVars | null): void {
  const root = document.documentElement
  const style = themeStyle(vars ?? DEFAULT_VARS)
  for (const [key, value] of Object.entries(style)) root.style.setProperty(key, value)
}

/** "47 128 94" back to #2f805e, for places that need a hex (the browser bar colour). */
export function varsToHex(tripleValue: string): string {
  const [r, g, b] = tripleValue.split(' ').map(Number)
  return `#${[r, g, b].map((value) => Math.round(value).toString(16).padStart(2, '0')).join('')}`
}

/** The palette as swatches, so the admin sees the whole thing before saving. */
export function paletteSwatches(vars: ThemeVars): { key: string; label: string; hex: string }[] {
  const wanted: [string, string][] = [
    ['brand', 'الأساسي'],
    ['brand-29', 'أغمق'],
    ['brand-17', 'غامق جدًا'],
    ['brand-94', 'فاتح'],
    ['brand-82', 'حدود'],
    ['ink', 'النص'],
    ['accent', 'التمييز'],
    ['accent-74', 'تمييز فاتح'],
    ['paper', 'الخلفية'],
    ['line', 'الفواصل'],
  ]
  return wanted
    .filter(([key]) => Boolean(vars[key]))
    .map(([key, label]) => ({ key, label, hex: varsToHex(vars[key]) }))
}
