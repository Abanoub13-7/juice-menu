/**
 * The printable A3 menu for one shop.
 *
 * One grid, one type scale, one chip, one band: every page is built from four columns of
 * 94.75mm with 7mm gutters, and every colour is a role taken from the shop's own palette,
 * so a shop with different colours gets the same sheet in its own colours. The layout is
 * balanced rather than filled: the packer aims every column at the same height, which is
 * what keeps the four columns ending on one line at the foot of the page.
 *
 * The sheet is plain HTML with its own stylesheet. The server prints it in a headless
 * browser, so the Arabic shapes correctly, the text stays vector, and the page box is a real
 * 420x297mm sheet.
 */

import type { CatalogRow } from './catalog'
import type { MenuBundle } from './menuBundle'
import { themeVarsFor, varsToHex, isHexColor } from './theme'

export interface MenuPrintShop {
  id: string
  nameAr: string
  nameEn: string | null
  phone: string | null
  address: string | null
  logoUrl: string | null
  currencyLabel: string
}

/**
 * The colour roles the sheet draws with. Every one of them comes from the shop's theme, so
 * nothing on the page is a one-off colour: a shop that picks another colour gets a menu in
 * that colour, from the ground up.
 */
export interface MenuPalette {
  ground: string
  groundWarm: string
  bandFrom: string
  bandTo: string
  bandInk: string
  accent: string
  accentDeep: string
  ink: string
  muted: string
  rule: string
  chip: [string, string, string, string]
  chipInk: string
  cardFrom: string
  cardTo: string
}

export interface MenuPrintSize {
  label: string
  price: number
}

export interface MenuPrintProduct {
  name: string
  nameEn: string | null
  seasonal: boolean
  sizes: MenuPrintSize[]
}

export type MenuPrintItem =
  | { kind: 'sub'; text: string }
  | { kind: 'product'; product: MenuPrintProduct }

export interface MenuPrintSection {
  id: string
  name: string
  nameEn: string | null
  imageUrl: string | null
  /** True when the photo is too small to sit large in the band, so it gets the small frame. */
  imageSmall?: boolean
  items: MenuPrintItem[]
  isAddons?: boolean
}

export interface MenuPrintInput {
  shop: MenuPrintShop
  sections: MenuPrintSection[]
  palette: MenuPalette
  /** The serialized <svg> of the shop's QR code. */
  qrSvg: string
  /** What the code opens, shown under it. */
  menuUrl: string
  /** Where the app is served from, for photos and fonts that live on it. */
  baseUrl?: string
}

/** Heights of every measured row, keyed by its data-h id, in CSS pixels. */
export type MenuHeights = Record<string, number>

// --- palette -----------------------------------------------------------------

function hexToRgb(hex: string): [number, number, number] {
  const value = hex.replace('#', '')
  const full = value.length === 3 ? value.split('').map((c) => c + c).join('') : value
  return [
    parseInt(full.slice(0, 2), 16) || 0,
    parseInt(full.slice(2, 4), 16) || 0,
    parseInt(full.slice(4, 6), 16) || 0,
  ]
}

/** Darkens a colour toward black by `amount` (0..1), for the chip ramp. */
function deepen(hex: string, amount: number): string {
  const [r, g, b] = hexToRgb(hex)
  const mix = (channel: number) => Math.max(0, Math.min(255, Math.round(channel * (1 - amount))))
  return `#${[mix(r), mix(g), mix(b)].map((c) => c.toString(16).padStart(2, '0')).join('')}`
}

function rgba(hex: string, alpha: number): string {
  const [r, g, b] = hexToRgb(hex)
  return `rgba(${r}, ${g}, ${b}, ${alpha})`
}

/** The roles, derived from the shop's own theme tokens. */
export function menuPaletteFor(brandColor: string | null | undefined, overrides?: Record<string, string>): MenuPalette {
  const vars = themeVarsFor(isHexColor(brandColor) ? brandColor : null, overrides)
  const hex = (key: string) => varsToHex(vars[key] ?? '#2f805e')
  const brand = hex('brand')
  const accent = hex('accent')
  return {
    ground: hex('accent-99'),
    groundWarm: hex('accent-96'),
    bandFrom: hex('brand-19'),
    bandTo: hex('brand'),
    bandInk: hex('on-hero'),
    accent,
    accentDeep: hex('accent-51'),
    ink: hex('brand-17'),
    muted: hex('brand-34'),
    rule: rgba(brand, 0.16),
    // one chip component, four steps of the same accent so sizes stay distinguishable
    chip: [deepen(accent, 0.32), deepen(accent, 0.18), deepen(accent, 0.06), accent],
    chipInk: '#ffffff',
    cardFrom: '#ffffff',
    cardTo: hex('accent-98'),
  }
}

// --- page geometry -----------------------------------------------------------

const PX_PER_MM = 3.7795275591
const MEASURE_SLACK = 1.03
/** The column box inside a page: 297 - 9 - 8 margins - 33 header - 5 gap - 8 footer - 4 gap. */
const COLUMN_CAP = 230
/** The thin strip a section reopens with in a later column: no photo, one line. */
const CONT_HEAD = 8
/** A section that is being cut keeps at least this many rows in the piece, so a column never
 *  ends on two stray lines under a fresh band. */
const MIN_PIECE_ROWS = 2
const COLUMNS_PER_PAGE = 4
const SECTION_GAP = 3

function mm(px: number): number {
  return (px / PX_PER_MM) * MEASURE_SLACK
}

function money(value: number): string {
  const rounded = Math.round(Number(value) * 100) / 100
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(2)
}

function esc(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

function abs(url: string, base?: string): string {
  if (!url || !base || /^(https?:|data:|blob:)/i.test(url)) return url
  return url.startsWith('/') ? `${base.replace(/\/$/, '')}${url}` : url
}

// --- the shop's own data into sections ---------------------------------------

export function buildMenuSections(bundle: MenuBundle): MenuPrintSection[] {
  const categories = (bundle.categories as unknown as Record<string, unknown>[])
    .filter((row) => row.is_active !== false)
    .map((row) => ({
      id: String(row.id ?? ''),
      name: String(row.name ?? ''),
      nameEn: row.name_en ? String(row.name_en) : null,
      imageUrl: row.image_url ? String(row.image_url) : null,
      sort: Number(row.sort_order ?? 0),
    }))
    .filter((row) => row.id && row.name)
    .sort((a, b) => a.sort - b.sort)

  const rows = (bundle.catalog as unknown as Partial<CatalogRow>[]).filter(
    (row) => row.is_active !== false && row.product_is_active !== false,
  )

  const sections: MenuPrintSection[] = []
  for (const category of categories) {
    const own = rows
      .filter((row) => String(row.category_id) === category.id)
      .sort(
        (a, b) =>
          Number(a.product_sort_order ?? 0) - Number(b.product_sort_order ?? 0) ||
          Number(a.size_sort_order ?? 0) - Number(b.size_sort_order ?? 0),
      )
    if (!own.length) continue

    const items: MenuPrintItem[] = []
    const seenSub = new Set<string>()
    const byProduct = new Map<string, MenuPrintProduct>()
    let lastSub: string | null = null

    for (const row of own) {
      const sub = row.subcategory_name ? String(row.subcategory_name) : ''
      if (sub !== lastSub) {
        if (sub && !seenSub.has(sub)) {
          seenSub.add(sub)
          items.push({ kind: 'sub', text: sub })
        }
        lastSub = sub
      }
      const id = String(row.product_id)
      let product = byProduct.get(id)
      if (!product) {
        product = {
          name: String(row.product_name ?? ''),
          nameEn: row.product_name_en ? String(row.product_name_en) : null,
          seasonal: Boolean(row.seasonal_price),
          sizes: [],
        }
        byProduct.set(id, product)
        items.push({ kind: 'product', product })
      }
      const size = String(row.size ?? '')
      product.sizes.push({ label: size === 'السعر' ? '' : size, price: Number(row.unit_price ?? 0) })
    }

    sections.push({
      id: category.id,
      name: category.name,
      nameEn: category.nameEn,
      imageUrl: category.imageUrl,
      items,
    })
  }

  const addons = (bundle.addons as unknown as Record<string, unknown>[])
    .filter((row) => row.is_active !== false)
    .map((row) => ({
      name: String(row.name ?? ''),
      nameEn: row.name_en ? String(row.name_en) : null,
      price: Number(row.price ?? 0),
      sort: Number(row.sort_order ?? 0),
    }))
    .filter((row) => row.name)
    .sort((a, b) => a.sort - b.sort)

  if (addons.length) {
    sections.push({
      id: 'addons',
      name: 'الإضافات',
      nameEn: 'Add-ons',
      imageUrl: null,
      isAddons: true,
      items: addons.map((addon) => ({
        kind: 'product' as const,
        product: { name: addon.name, nameEn: addon.nameEn, seasonal: false, sizes: [{ label: '', price: addon.price }] },
      })),
    })
  }

  return sections
}

export function countProducts(sections: MenuPrintSection[]): number {
  return sections.reduce(
    (total, section) =>
      section.isAddons ? total : total + section.items.filter((item) => item.kind === 'product').length,
    0,
  )
}

// --- markup ------------------------------------------------------------------

function chips(product: MenuPrintProduct, palette: MenuPalette): string {
  // The shop orders sizes largest first; the sheet reads them smallest first, so the price
  // grows in reading order. The colour step stays tied to the size, not to where it sits.
  const ordered = product.sizes
    .map((size, index) => ({ size, step: palette.chip[Math.min(index, 3)] }))
    .reverse()
  const many = ordered.length > 3 ? ' n4' : ''
  return (
    `<div class="chips${many}">` +
    ordered
      .map(({ size, step }) => {
        const label = size.label ? `<u>${esc(size.label)}</u>` : ''
        const long = size.label.length > 2 ? ' lg' : ''
        return `<i class="chip${long}" style="--chip:${step}">${label}<b>${esc(money(size.price))}</b></i>`
      })
      .join('') +
    '</div>'
  )
}

function itemHtml(item: MenuPrintItem, uid: string, palette: MenuPalette): string {
  if (item.kind === 'sub') return `<div class="subhead" data-h="${esc(uid)}">${esc(item.text)}</div>`
  const product = item.product
  const season = product.seasonal ? '<em class="season">موسمي</em>' : ''
  return (
    `<div class="prow" data-h="${esc(uid)}">` +
    `<div class="pname"><b>${esc(product.name)}</b><span>${esc(product.nameEn ?? '')}</span></div>` +
    `${season}${chips(product, palette)}</div>`
  )
}

/** The letter that stands in for a section with no photograph: the name without its article. */
function initial(name: string): string {
  const trimmed = name.trim()
  const bare = trimmed.length > 3 && trimmed.startsWith('ال') ? trimmed.slice(2) : trimmed
  return bare.charAt(0)
}

function bandHtml(section: MenuPrintSection, continued: boolean, base?: string): string {
  // A section that carries on in the next column reopens on a thin labelled strip: repeating
  // the full band with its photo a second time reads as a new section, not the same one.
  if (continued) {
    return (
      `<div class="cathead cont"><b>${esc(section.name)}</b>` +
      `<em>تكملة</em><i class="rule"></i></div>`
    )
  }
  const photo = section.imageUrl
    ? `<img class="shot${section.imageSmall ? ' sm' : ''}" src="${esc(abs(section.imageUrl, base))}" alt="">`
    : `<span class="ph">${esc(initial(section.name))}</span>`
  return (
    `<div class="cathead">${photo}` +
    `<div class="t"><b>${esc(section.name)}</b>` +
    `<span>${esc(section.nameEn ?? '')}</span><i class="rule"></i></div></div>`
  )
}

function sectionBodyHtml(
  section: MenuPrintSection,
  items: MenuPrintItem[],
  continued: boolean,
  palette: MenuPalette,
  base?: string,
): string {
  if (section.isAddons) {
    const rows = items.map((item, index) => itemHtml(item, `addons-${index}`, palette)).join('')
    return `<div class="addons"><div class="ah">${esc(section.name)}<span>${esc(
      (section.nameEn ?? '').toUpperCase(),
    )}</span></div>${rows}</div>`
  }
  const body = items.map((item, index) => itemHtml(item, `${section.id}-${index}`, palette)).join('')
  return `<div class="cat">${bandHtml(section, continued, base)}${body}</div>`
}

// --- measuring ---------------------------------------------------------------

export function measureHtml(input: MenuPrintInput): string {
  const blocks = input.sections
    .map((section) => {
      if (section.isAddons) {
        const rows = section.items.map((item, index) => itemHtml(item, `addons-${index}`, input.palette)).join('')
        return `<div class="cat"><div data-h="H-${esc(section.id)}"><div class="addons"><div class="ah">${esc(
          section.name,
        )}<span>${esc((section.nameEn ?? '').toUpperCase())}</span></div></div></div>${rows}</div>`
      }
      const head = `<div data-h="H-${esc(section.id)}">${bandHtml(section, false, input.baseUrl)}</div>`
      const body = section.items
        .map((item, index) => itemHtml(item, `${section.id}-${index}`, input.palette))
        .join('')
      return `<div class="cat">${head}${body}</div>`
    })
    .join('')
  return document_(
    `<section class="page measure-page"><div class="cols measure-cols">${blocks}</div></section>`,
    'measure',
    input,
  )
}

// --- packing -----------------------------------------------------------------

export interface PackedItem {
  section: MenuPrintSection
  continued: boolean
  items: MenuPrintItem[]
}

interface PreparedSection {
  section: MenuPrintSection
  headHeight: number
  items: { item: MenuPrintItem; height: number }[]
  total: number
  /** True once the section has already started in an earlier column: it opens on the strip. */
  continued: boolean
}

export interface PackedColumn {
  blocks: PackedItem[]
  used: number
}

function prepare(sections: MenuPrintSection[], heights: MenuHeights): PreparedSection[] {
  return sections.map((section) => {
    const headHeight = mm(heights[`H-${section.id}`] ?? 80)
    const items = section.items.map((item, index) => ({
      item,
      height: mm(heights[section.isAddons ? `addons-${index}` : `${section.id}-${index}`] ?? 40),
    }))
    const body = items.reduce((total, entry) => total + entry.height, 0)
    return { section, headHeight, items, total: headHeight + body + SECTION_GAP, continued: false }
  })
}

/**
 * Fills columns one after another, each as tall as `height` allows, cutting a section at the
 * row where the column runs out and reopening it on the continuation strip in the next one.
 * Every column ends within a row of `height`, which is what makes the four columns of a sheet
 * end on one line.
 */
function fillColumns(prepared: PreparedSection[], height: number): PackedColumn[] {
  const columns: PackedColumn[] = []
  const queue = prepared.map((entry) => ({ ...entry }))

  while (queue.length && columns.length < 60) {
    const column: PackedItem[] = []
    let used = 0
    while (queue.length) {
      const next = queue[0]
      const head = next.continued ? CONT_HEAD : next.headHeight
      const space = height - used
      const body = (items: PreparedSection['items']) => items.reduce((total, entry) => total + entry.height, 0)

      if (!next.items.length) {
        if (head + SECTION_GAP > space && column.length) break
        column.push({ section: next.section, continued: next.continued, items: [] })
        used += head + SECTION_GAP
        queue.shift()
        continue
      }

      let take = 0
      let filled = head
      while (take < next.items.length && filled + next.items[take].height <= space) {
        filled += next.items[take].height
        take += 1
      }

      if (take === next.items.length) {
        column.push({ section: next.section, continued: next.continued, items: next.items.map((entry) => entry.item) })
        used += filled + SECTION_GAP
        queue.shift()
        continue
      }

      // A couple of rows under a fresh band at the foot of a column reads as a stray scrap:
      // close the column and let the section start clean at the top of the next one, unless
      // there is nothing in the column yet, in which case the rows have to go somewhere.
      if (take >= MIN_PIECE_ROWS || !column.length) {
        if (take === 0) take = 1
        const items = next.items.slice(0, take)
        column.push({ section: next.section, continued: next.continued, items: items.map((entry) => entry.item) })
        used += head + body(items) + SECTION_GAP
        const left = next.items.slice(take)
        queue[0] = {
          section: next.section,
          headHeight: next.headHeight,
          items: left,
          total: CONT_HEAD + body(left) + SECTION_GAP,
          continued: true,
        }
      }
      break
    }
    if (!column.length) break
    columns.push({ blocks: column, used })
  }
  return columns
}

export interface MenuPage {
  columns: PackedColumn[]
}

/** The card at the end of the menu is packed like a block so the columns balance around it. */
const ABOUT_ID = 'about'
const ABOUT_HEIGHT = 80

function aboutPrepared(): PreparedSection {
  return {
    section: { id: ABOUT_ID, name: '', nameEn: '', items: [] } as unknown as MenuPrintSection,
    headHeight: ABOUT_HEIGHT,
    items: [],
    total: ABOUT_HEIGHT,
    continued: false,
  }
}

export function layoutMenu(sections: MenuPrintSection[], heights: MenuHeights): MenuPage[] {
  const prepared = [...prepare(sections, heights), aboutPrepared()]
  const total = prepared.reduce((sum, entry) => sum + entry.total, 0)
  const fewestPages = Math.max(1, Math.ceil(total / (COLUMN_CAP * COLUMNS_PER_PAGE)))

  // The sheet that uses the fewest pages wins, and inside it the columns are made as short as
  // they can be while still fitting: that is what spreads a short last sheet over all four of
  // its columns instead of filling two and leaving two blank.
  for (let pages = fewestPages; pages <= 12; pages += 1) {
    const budget = pages * COLUMNS_PER_PAGE
    if (fillColumns(prepared, COLUMN_CAP).length > budget) continue
    let low = 40
    let high = COLUMN_CAP
    let best: PackedColumn[] | null = null
    for (let step = 0; step < 12; step += 1) {
      const middle = (low + high) / 2
      const columns = fillColumns(prepared, middle)
      if (columns.length <= budget) {
        best = columns
        high = middle
      } else {
        low = middle
      }
    }
    const columns = best ?? fillColumns(prepared, COLUMN_CAP)
    const out: MenuPage[] = []
    for (let index = 0; index < columns.length; index += COLUMNS_PER_PAGE) {
      out.push({ columns: columns.slice(index, index + COLUMNS_PER_PAGE) })
    }
    while (out.length < pages) out.push({ columns: [] })
    return out
  }

  const columns = fillColumns(prepared, COLUMN_CAP)
  const out: MenuPage[] = []
  for (let index = 0; index < columns.length; index += COLUMNS_PER_PAGE) {
    out.push({ columns: columns.slice(index, index + COLUMNS_PER_PAGE) })
  }
  return out.length ? out : [{ columns: [] }]
}

// --- the finished sheet ------------------------------------------------------

const PIN_ICON =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M12 21s7-6.1 7-11a7 7 0 1 0-14 0c0 4.9 7 11 7 11z"/><circle cx="12" cy="10" r="2.4"/></svg>'
const PHONE_ICON =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M4.5 3.5h3.2l1.7 4.3-2.2 1.4a12.4 12.4 0 0 0 5.9 5.9l1.4-2.2 4.3 1.7v3.2a1.6 1.6 0 0 1-1.8 1.6A16.6 16.6 0 0 1 2.9 5.3a1.6 1.6 0 0 1 1.6-1.8z"/></svg>'

function aboutCard(input: MenuPrintInput): string {
  const { shop } = input
  const total = countProducts(input.sections)
  const names = input.sections
    .filter((section) => !section.isAddons)
    .slice(0, 4)
    .map((section) => section.name)
  const blurb = `${names.join('، ')} — أكثر من ${total} صنف على المنيو.`
  const qr = input.qrSvg.replace(/width="[^"]*"/, 'width="100%"').replace(/height="[^"]*"/, 'height="100%"')
  const logo = shop.logoUrl ? `<img class="clogo" src="${esc(abs(shop.logoUrl, input.baseUrl))}" alt="">` : ''
  return (
    '<div class="about"><div class="glow"></div><div class="bar"></div>' +
    `<div class="qwrap"><div class="qbox">${qr}</div>${logo}</div>` +
    '<div class="cap">امسح الكود تطلب من المنيو أونلاين</div>' +
    '<div class="mid"><i class="crule"></i>' +
    `<div class="bt">${esc(shop.nameAr)}</div>` +
    `<div class="desc">${esc(blurb)}</div></div>` +
    (shop.address || shop.phone
      ? '<div class="contact">' +
        (shop.address ? `<div class="line">${PIN_ICON}<span>${esc(shop.address)}</span></div>` : '') +
        (shop.phone ? `<div class="line">${PHONE_ICON}<span><em>${esc(shop.phone)}</em></span></div>` : '') +
        '</div>'
      : '') +
    '</div>'
  )
}

function headerHtml(input: MenuPrintInput): string {
  const { shop } = input
  const logo = abs(shop.logoUrl || '/platform-logo.png', input.baseUrl)
  return (
    '<div class="head"><div class="hglow"></div><div class="hrings"></div>' +
    `<div class="hlogo"><img src="${esc(logo)}" alt=""></div>` +
    `<div class="titles"><h1>${esc(shop.nameAr)}</h1>` +
    (shop.nameEn ? `<div class="en">${esc(shop.nameEn)}</div>` : '') +
    '<i class="hrule"></i></div>' +
    '<div class="meta">' +
    (shop.phone ? `<div class="tel">${PHONE_ICON}<span>${esc(shop.phone)}</span></div>` : '') +
    (shop.address ? `<div class="addr">${PIN_ICON}<span>${esc(shop.address)}</span></div>` : '') +
    '</div></div>'
  )
}

function pageHtml(input: MenuPrintInput, page: MenuPage, index: number, total: number): string {
  const columns = page.columns.map((column) => {
    const inner = column.blocks
      .map((block) =>
        block.section.id === ABOUT_ID
          ? aboutCard(input)
          : sectionBodyHtml(block.section, block.items, block.continued, input.palette, input.baseUrl),
      )
      .join('')
    return `<div class="col">${inner}</div>`
  })
  while (columns.length < COLUMNS_PER_PAGE) columns.push('<div class="col"></div>')
  return (
    '<section class="page">' +
    `<img class="wm" src="${esc(abs(input.shop.logoUrl || '/platform-logo.png', input.baseUrl))}" alt="">` +
    headerHtml(input) +
    `<div class="cols">${columns.join('')}</div>` +
    '<div class="foot">' +
    `<div class="pn">${index + 1} / ${total}</div>` +
    `<div class="fmid">${esc(input.shop.nameAr)}${input.shop.address ? ` · ${esc(input.shop.address)}` : ''}</div>` +
    `<div class="fright">${esc(input.shop.phone ?? '')}</div>` +
    '</div>' +
    '</section>'
  )
}

export function renderHtml(input: MenuPrintInput, heights: MenuHeights): string {
  const pages = layoutMenu(input.sections, heights)
  const body = pages.map((page, index) => pageHtml(input, page, index, pages.length)).join('')
  return document_(body, '', input)
}

export function pageCount(input: MenuPrintInput, heights: MenuHeights): number {
  return layoutMenu(input.sections, heights).length
}

// --- the stylesheet ----------------------------------------------------------

function stylesheet(input: MenuPrintInput): string {
  const p = input.palette
  return `
@page { size: 420mm 297mm; margin: 0 }
@font-face{font-family:'Noto Kufi Arabic';font-weight:400;font-style:normal;font-display:block;
  src:url('/fonts/noto-kufi-arabic-400.woff2') format('woff2')}
@font-face{font-family:'Noto Kufi Arabic';font-weight:700 900;font-style:normal;font-display:block;
  src:url('/fonts/noto-kufi-arabic-700.woff2') format('woff2')}
:root{
  --ground:${p.ground}; --ground-warm:${p.groundWarm};
  --band-from:${p.bandFrom}; --band-to:${p.bandTo}; --band-ink:${p.bandInk};
  --accent:${p.accent}; --accent-deep:${p.accentDeep};
  --ink:${p.ink}; --muted:${p.muted}; --rule:${p.rule};
  --chip-ink:${p.chipInk};
  --card-from:${p.cardFrom}; --card-to:${p.cardTo};
}
*{box-sizing:border-box;margin:0;padding:0}
html,body{font-family:'Noto Kufi Arabic',sans-serif;-webkit-font-smoothing:antialiased}
body{background:var(--ground);color:var(--ink)}
.page{width:420mm;height:297mm;position:relative;overflow:hidden;padding:9mm 10mm 8mm;
  display:flex;flex-direction:column;break-after:page;
  background:
    radial-gradient(170mm 130mm at 0% 100%, ${p.groundWarm} 0%, rgba(255,255,255,0) 70%),
    radial-gradient(120mm 90mm at 100% 18%, ${rgba(p.accent, 0.07)} 0%, rgba(255,255,255,0) 72%),
    var(--ground)}
.page:last-child{break-after:auto}
.page > *{position:relative;z-index:1}
.page > .wm{position:absolute;z-index:0;width:170mm;height:170mm;object-fit:contain;left:-38mm;bottom:-34mm;
  opacity:.075;transform:rotate(-14deg);pointer-events:none}

/* header block */
.head{position:relative;height:33mm;border-radius:5mm;display:flex;align-items:center;gap:7mm;
  padding:0 8mm 0 7mm;overflow:hidden;color:var(--band-ink);
  background:linear-gradient(105deg,var(--band-from) 0%,var(--band-to) 78%,var(--accent-deep) 165%);
  box-shadow:0 1.4mm 3.4mm rgba(12,40,26,.22), inset 0 0 0 .5mm rgba(255,255,255,.14)}
.head .hglow{position:absolute;width:90mm;height:90mm;border-radius:50%;right:-20mm;top:-38mm;
  background:radial-gradient(circle,rgba(255,255,255,.18),rgba(255,255,255,0) 70%)}
.head .hrings{position:absolute;width:120mm;height:120mm;border-radius:50%;left:-48mm;bottom:-78mm;
  border:.5mm solid rgba(255,255,255,.16);box-shadow:0 0 0 5mm rgba(255,255,255,0),0 0 0 5.5mm rgba(255,255,255,.1),0 0 0 11mm rgba(255,255,255,0),0 0 0 11.5mm rgba(255,255,255,.07)}
.hlogo{position:relative;width:27mm;height:27mm;flex:none;
  display:flex;align-items:center;justify-content:center;
  filter:drop-shadow(0 .8mm 1.8mm rgba(8,30,20,.4))}
.hlogo img{max-width:100%;max-height:100%;object-fit:contain}
.titles{position:relative;flex:1;min-width:0}
.titles h1{font-size:30pt;font-weight:800;line-height:1.1;letter-spacing:-.01em}
.titles .en{font-size:8.6pt;letter-spacing:.34em;text-transform:uppercase;opacity:.84;margin-top:1.4mm;font-weight:600}
.titles .hrule{display:block;width:22mm;height:.8mm;border-radius:1mm;background:var(--accent);margin-top:2.2mm}
.meta{position:relative;flex:none;width:92mm;display:flex;flex-direction:column;gap:2.4mm;
  padding-inline-start:7mm;border-inline-start:.35mm solid rgba(255,255,255,.28)}
.meta .tel{display:flex;align-items:center;gap:2.4mm;align-self:flex-start;background:var(--accent);color:#fff;
  font-size:13pt;font-weight:800;padding:1.3mm 5mm 1.3mm 4mm;border-radius:9mm;direction:ltr;letter-spacing:.04em}
.meta .tel svg{width:4.4mm;height:4.4mm;flex:none}
.meta .addr{display:flex;align-items:flex-start;gap:2mm;font-size:7.6pt;opacity:.92;line-height:1.5}
.meta .addr svg{width:4mm;height:4mm;flex:none;margin-top:.2mm}

/* columns */
.cols{height:230mm;margin-top:5mm;display:flex;flex-direction:row;gap:7mm}
.col{width:94.75mm;flex:none;display:flex;flex-direction:column}
.cat{margin-bottom:3mm}

/* section banner: the photo is a panel of the banner, cut on a slant, not a square in a strip */
.cathead{position:relative;display:flex;align-items:stretch;gap:0;border-radius:3.6mm;
  height:25mm;margin-bottom:1.8mm;overflow:hidden;color:var(--band-ink);
  background:linear-gradient(100deg,var(--band-from),var(--band-to));
  box-shadow:0 1mm 2.4mm rgba(12,40,26,.18)}
.cathead .shot{position:relative;width:47mm;height:100%;flex:none;object-fit:cover;
  clip-path:polygon(14% 0,100% 0,100% 100%,0 100%);background:#fff}
.cathead .shot.sm{width:36mm}
.cathead .ph{position:relative;width:34mm;height:100%;flex:none;
  clip-path:polygon(14% 0,100% 0,100% 100%,0 100%);background:rgba(255,255,255,.16);
  display:flex;align-items:center;justify-content:center;font-size:30pt;font-weight:800;
  color:var(--band-ink);opacity:.92}
.cathead .t{position:relative;flex:1;min-width:0;padding:1.8mm 4mm 1.8mm 3.4mm;
  display:flex;flex-direction:column;justify-content:center}
.cathead .t b{display:block;font-size:13pt;font-weight:800;line-height:1.18}
.cathead .t span{display:block;font-size:6.2pt;letter-spacing:.16em;text-transform:uppercase;opacity:.82;line-height:1.3;margin-top:.8mm}
.cathead .rule{display:block;width:12mm;height:.8mm;border-radius:1mm;background:var(--accent);margin-top:1.8mm}
.cathead.cont{display:flex;align-items:center;gap:2mm;padding:0 0 .9mm;border-radius:0;background:none;height:auto;min-height:0;overflow:visible;
  box-shadow:none;color:var(--accent-deep);margin-bottom:1.2mm;border-bottom:.4mm solid ${rgba(p.accent, 0.35)}}
.cathead.cont .rule{width:auto;flex:1;height:.25mm;background:var(--rule);margin:0}
.cathead.cont b{font-size:8pt;font-weight:800;letter-spacing:.01em;display:inline;line-height:1.2}
.cathead.cont em{font-style:normal;font-size:5.6pt;font-weight:700;color:var(--muted);
  border:.25mm solid var(--rule);border-radius:1mm;padding:.2mm 1.1mm}

/* rows */
.subhead{font-size:7.8pt;font-weight:800;color:var(--accent-deep);margin:1.6mm 0 1mm;padding:0 0 .7mm;
  border-bottom:.4mm solid ${rgba(p.accent, 0.4)};letter-spacing:.01em}
.prow{display:flex;align-items:center;gap:2mm;padding:1.2mm 1.6mm 1.1mm;border-radius:1.6mm;
  border-bottom:.2mm solid ${rgba(p.accent, 0.2)}}
.cat > .prow:nth-child(even){background:${rgba(p.accent, 0.07)}}
.pname{flex:1;min-width:0}
.pname b{display:block;font-size:8.7pt;font-weight:800;line-height:1.22;color:var(--ink)}
.pname span{display:block;font-size:5.3pt;line-height:1.3;color:var(--muted);direction:ltr;text-align:right;letter-spacing:.015em}
.season{flex:none;align-self:center;font-style:normal;font-size:4.8pt;font-weight:800;line-height:1.2;
  color:var(--accent-deep);background:#fff;border:.25mm solid ${rgba(p.accent, 0.5)};border-radius:2mm;padding:.45mm 1.4mm;
  white-space:nowrap}
.chips{display:flex;gap:1.1mm;flex:none;width:42.5mm;justify-content:flex-start}
.chips.n4{width:46mm;gap:.8mm}
.chip{width:13mm;height:6.8mm;border-radius:4mm;display:flex;align-items:center;justify-content:center;gap:.9mm;
  line-height:1;font-style:normal;padding:0 .8mm;
  background:color-mix(in srgb,var(--chip) 13%,#fff);border:.25mm solid color-mix(in srgb,var(--chip) 60%,#fff)}
.chips.n4 .chip{width:10.4mm;gap:.6mm;padding:0 .5mm}
.chip u{text-decoration:none;flex:none;min-width:3.1mm;height:3.1mm;border-radius:2mm;padding:0 .5mm;
  display:flex;align-items:center;justify-content:center;
  background:var(--chip);color:#fff;font-size:4.2pt;font-weight:800;letter-spacing:.02em}
.chips.n4 .chip u{min-width:2.6mm;height:2.6mm;font-size:3.8pt}
.chip.lg{flex-direction:column;gap:.25mm;height:8.4mm;border-radius:3.2mm;padding:.4mm .5mm}
.chip.lg u{background:none;color:var(--chip);min-width:0;height:auto;padding:0;font-size:4.6pt;line-height:1.1;white-space:nowrap}
.chips.n4 .chip.lg u{font-size:4.1pt;min-width:0;height:auto}
.chip b{font-size:8.2pt;font-weight:800;color:var(--ink);letter-spacing:-.01em}
.chips.n4 .chip b{font-size:7.2pt}

/* add-ons */
.addons{border:.35mm solid var(--rule);border-radius:3mm;padding:2.4mm 2.6mm;
  background:linear-gradient(180deg,rgba(255,255,255,.85),rgba(255,255,255,.5));
  box-shadow:0 .8mm 2mm rgba(12,40,26,.08)}
.addons .prow{justify-content:space-between}
.addons .prow:last-child{border-bottom:0}
.addons .chips{width:auto}
.addons .ah{font-size:10pt;font-weight:800;color:var(--ink);margin-bottom:1.2mm}
.addons .ah span{font-size:6pt;color:var(--accent-deep);font-weight:700;letter-spacing:.08em;
  display:inline-block;margin-inline-start:2.5mm;vertical-align:middle}

/* footer */
.foot{display:flex;align-items:center;gap:4mm;margin-top:auto;height:8mm;
  border-top:.3mm solid var(--rule);font-size:6.9pt;color:var(--muted)}
.foot .pn{font-weight:800;color:#fff;background:linear-gradient(180deg,var(--band-to),var(--band-from));
  border-radius:6mm;padding:.9mm 3mm;direction:ltr;letter-spacing:.06em}
.foot .fmid{flex:1;text-align:center}
.foot .fright{direction:ltr;font-weight:700;color:var(--ink)}

/* closing card: QR, the line about the place, then phone and address as one composed block */
.about{flex:1;position:relative;overflow:hidden;display:flex;flex-direction:column;align-items:center;
  justify-content:flex-start;gap:3.2mm;border-radius:5mm;padding:8mm 5mm 6mm;
  background:linear-gradient(165deg,var(--card-from) 0%,var(--card-to) 100%);
  border:.25mm solid var(--rule);
  box-shadow:0 2mm 5mm rgba(12,40,26,.13), inset 0 0 0 .6mm rgba(255,255,255,.75)}
.about .glow{position:absolute;width:70mm;height:70mm;border-radius:50%;top:-24mm;left:-24mm;
  background:radial-gradient(circle,${rgba(p.accent, 0.18)},rgba(255,255,255,0) 70%)}
.about .bar{position:absolute;top:0;right:0;left:0;height:2.4mm;
  background:linear-gradient(90deg,var(--band-from),var(--band-to) 55%,var(--accent))}
.qwrap{position:relative}
.qbox{width:46mm;height:46mm;background:#fff;padding:2.4mm;border-radius:4mm;
  border:.3mm solid ${rgba(p.accent, 0.45)};box-shadow:0 .9mm 2.4mm rgba(12,40,26,.14)}
.qbox svg{width:100%;height:100%;display:block}
.clogo{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);width:15mm;height:15mm;
  object-fit:contain;filter:drop-shadow(0 .5mm 1.2mm rgba(12,40,26,.3))}
.cap{font-size:7.6pt;color:var(--accent-deep);font-weight:800;text-align:center;line-height:1.5;
  background:#fff;border:.25mm solid ${rgba(p.accent, 0.4)};border-radius:6mm;padding:1.3mm 4mm}
.mid{display:flex;flex-direction:column;align-items:center;gap:1.6mm;width:100%}
.crule{width:20mm;height:.6mm;border-radius:1mm;background:linear-gradient(90deg,transparent,var(--accent),transparent);margin:1mm 0 .6mm}
.bt{font-size:13pt;font-weight:800;color:var(--ink);text-align:center;line-height:1.3}
.desc{font-size:7.4pt;color:var(--muted);text-align:center;line-height:1.7;margin:0 1mm}
.contact{width:100%;margin-top:auto;display:flex;flex-direction:column;gap:2.2mm;border-top:.3mm solid ${rgba(p.accent, 0.35)};padding-top:3mm}
.line{display:flex;align-items:center;gap:2.4mm;font-size:7.4pt;color:var(--ink);line-height:1.45}
.line svg{width:6.6mm;height:6.6mm;flex:none;padding:1.5mm;border-radius:50%;color:#fff;background:var(--accent-deep)}
.line em{font-style:normal;font-weight:800;color:var(--ink);direction:ltr;unicode-bidi:embed;font-size:9.4pt;letter-spacing:.03em}

/* measuring */
.measure-page{height:auto;padding:0;background:#fff}
.measure-cols{display:block;height:auto;width:94.75mm;margin:0}
.measure-cols .cat{margin-bottom:0}
`
}

function document_(body: string, extraClass: string, input: MenuPrintInput): string {
  const base = input.baseUrl
  const style = base
    ? stylesheet(input).replace(/url\('(\/[^']+)'\)/g, (_m, path: string) => `url('${abs(path, base)}')`)
    : stylesheet(input)
  return (
    '<!doctype html><html dir="rtl" lang="ar">' +
    '<head><meta charset="utf-8">' +
    `<title>${esc(input.shop.nameAr)} - منيو A3</title>` +
    `<meta name="author" content="${esc(input.shop.nameAr)}">` +
    `<meta name="description" content="منيو ${esc(input.shop.nameAr)} - مقاس A3 بالعرض">` +
    `<meta name="generator" content="juice-menu">` +
    `<style>${style}</style></head>` +
    `<body class="${extraClass}">${body}</body></html>`
  )
}
