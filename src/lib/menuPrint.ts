/**
 * The printable A3 menu for one shop.
 *
 * This is the same sheet that used to be produced by hand for the owner: four columns per
 * page, right to left, a green band over every category with its photo and its two names,
 * and one row per product carrying the name and its price chips. Everything on it comes
 * from the shop's own rows - its categories, its products, its sizes, its add-ons, its
 * name, phone, address and logo - so any shop gets its own menu out of this one path.
 *
 * The sheet is built as plain HTML with its own stylesheet and printed from a hidden
 * frame: the browser lays it out, so the Arabic shapes correctly, the text stays vector in
 * the PDF, and the page box is a real 420x297mm sheet. Nothing here draws into a canvas,
 * which is what keeps the printed text sharp at any zoom.
 *
 * The split between `measureHtml` and `renderHtml` is deliberate: column packing needs the
 * real height of every row, and heights only exist once the browser has laid the rows out.
 * The exporter writes the measuring document into a frame, reads the heights, and calls
 * `renderHtml` with them.
 */

import type { CatalogRow } from './catalog'
import type { MenuBundle } from './menuBundle'

export interface MenuPrintShop {
  id: string
  nameAr: string
  nameEn: string | null
  phone: string | null
  address: string | null
  logoUrl: string | null
  currencyLabel: string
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
  items: MenuPrintItem[]
  /** The add-ons box is drawn as a bordered block instead of a category band. */
  isAddons?: boolean
}

export interface MenuPrintInput {
  shop: MenuPrintShop
  sections: MenuPrintSection[]
  /** The serialized <svg> of the shop's QR code. */
  qrSvg: string
  /** What the code opens, shown under it. */
  menuUrl: string
  /**
   * Where the app is served from, for the photos and fonts that live on it. The browser
   * fills it from its own location; the server-side render has no location of its own, so
   * it passes its host here and every root-relative asset becomes absolute.
   */
  baseUrl?: string
}

/** Heights of every measured row, keyed by its data-h id, in CSS pixels. */
export type MenuHeights = Record<string, number>

// --- page geometry -----------------------------------------------------------
/** A4/A3 millimetres are laid out by the browser at 96dpi. */
const PX_PER_MM = 3.7795275591
/** A little slack on every measured height: fonts round differently per device. */
const MEASURE_SLACK = 1.03
/** The column box inside a page, in mm (297 - 8 - 6 header/footer - 240 columns). */
const COLUMN_CAP = 240
/** The info card needs at least this much left in a column to be worth placing. */
const CARD_MIN = 72
/** A column split never leaves a sliver shorter than this. */
const MIN_PIECE = 30
const COLUMNS_PER_PAGE = 4
const SECTION_GAP = 2.2

function mm(px: number): number {
  return (px / PX_PER_MM) * MEASURE_SLACK
}

function money(value: number): string {
  const rounded = Math.round(Number(value) * 100) / 100
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(2)
}

function esc(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

// --- the shop's own data into sections ---------------------------------------

/**
 * Groups the shop's catalog rows into the sections the menu prints: one per category in
 * the category order, sub-headings where the category has subcategories, and one product
 * row per product with all of its sizes as chips. Inactive rows are left out, exactly as
 * the customer menu leaves them out.
 */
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

/** How many products the sheet prints, for the line under the shop name in the card. */
export function countProducts(sections: MenuPrintSection[]): number {
  return sections.reduce(
    (total, section) =>
      section.isAddons ? total : total + section.items.filter((item) => item.kind === 'product').length,
    0,
  )
}

// --- markup ------------------------------------------------------------------

function chips(product: MenuPrintProduct): string {
  return product.sizes
    .map((size, index) => {
      const label = size.label ? `<u>${esc(size.label)}</u>` : ''
      return `<i class="c${Math.min(index, 3)}">${label}<b>${esc(money(size.price))}</b></i>`
    })
    .join('')
}

function itemHtml(item: MenuPrintItem, uid: string): string {
  if (item.kind === 'sub') return `<div class="subhead" data-h="${esc(uid)}">${esc(item.text)}</div>`
  const product = item.product
  const season = product.seasonal ? '<em class="season">حسب الموسم</em>' : ''
  return (
    `<div class="prow" data-h="${esc(uid)}">` +
    `<div class="pname"><b>${esc(product.name)}${season}</b><span>${esc(product.nameEn ?? '')}</span></div>` +
    `<div class="chips">${chips(product)}</div></div>`
  )
}

function abs(url: string, base?: string): string {
  if (!url || !base || /^(https?:|data:|blob:)/i.test(url)) return url
  return url.startsWith('/') ? `${base.replace(/\/$/, '')}${url}` : url
}

function bandHtml(section: MenuPrintSection, continued: boolean, base?: string): string {
  const photo = continued
    ? '<span class="ph"></span>'
    : section.imageUrl
      ? `<img src="${esc(abs(section.imageUrl, base))}" alt="">`
      : ''
  const tail = continued ? '<em class="cont">تكملة</em>' : ''
  return (
    `<div class="cathead${continued ? ' cont' : ''}">${photo}` +
    `<div class="t"><b>${esc(section.name)}${tail}</b><span>${esc(section.nameEn ?? '')}</span></div></div>`
  )
}

function sectionBodyHtml(section: MenuPrintSection, items: MenuPrintItem[], continued: boolean, base?: string): string {
  if (section.isAddons) {
    const rows = items.map((item, index) => itemHtml(item, `addons-${index}`)).join('')
    return `<div class="addons"><div class="ah">${esc(section.name)}<span>${esc(
      (section.nameEn ?? '').toUpperCase(),
    )}</span></div>${rows}</div>`
  }
  const body = items.map((item, index) => itemHtml(item, `${section.id}-${index}`)).join('')
  return `<div class="cat">${bandHtml(section, continued, base)}${body}</div>`
}

// --- measuring ---------------------------------------------------------------

/**
 * The document the exporter measures in: every row of every section laid out in one
 * narrow column at the real column width, each tagged with the id the packer looks up.
 */
export function measureHtml(input: MenuPrintInput): string {
  const blocks = input.sections
    .map((section) => {
      if (section.isAddons) {
        const rows = section.items
          .map((item, index) => itemHtml(item, `addons-${index}`))
          .join('')
        return `<div class="cat"><div data-h="H-${esc(section.id)}"><div class="addons"><div class="ah">${esc(
          section.name,
        )}<span>${esc((section.nameEn ?? '').toUpperCase())}</span></div></div></div>${rows}</div>`
      }
      const head = `<div data-h="H-${esc(section.id)}">${bandHtml(section, false, input.baseUrl)}</div>`
      const body = section.items.map((item, index) => itemHtml(item, `${section.id}-${index}`)).join('')
      return `<div class="cat">${head}${body}</div>`
    })
    .join('')
  return document_(`<section class="page measure-page"><div class="cols measure-cols">${blocks}</div></section>`, 'measure', input.baseUrl)
}

// --- packing -----------------------------------------------------------------

interface PackedItem {
  section: MenuPrintSection
  continued: boolean
  items: MenuPrintItem[]
}

interface PreparedSection {
  section: MenuPrintSection
  headHeight: number
  items: { item: MenuPrintItem; height: number }[]
  total: number
}

function prepare(sections: MenuPrintSection[], heights: MenuHeights): PreparedSection[] {
  return sections.map((section) => {
    const headHeight = mm(heights[`H-${section.id}`] ?? 60)
    const items = section.items.map((item, index) => ({
      item,
      height: mm(heights[section.isAddons ? `addons-${index}` : `${section.id}-${index}`] ?? 40),
    }))
    const body = items.reduce((total, entry) => total + entry.height, 0)
    return { section, headHeight, items, total: headHeight + body + SECTION_GAP }
  })
}

/**
 * Fills one page's columns, in order, out of what is left. A section that fits stays whole;
 * one that does not fit in the space left is split at the last row that still leaves a
 * readable piece on both sides, and the rest continues in the next column under a
 * "تكملة" band.
 */
interface PackedColumn {
  blocks: PackedItem[]
  used: number
}

function packPage(queue: PreparedSection[]): { columns: PackedColumn[]; rest: PreparedSection[] } {
  const columns: PackedColumn[] = []
  let column: PackedItem[] = []
  let used = 0
  const remaining = queue.slice()

  const closeColumn = () => {
    if (column.length) columns.push({ blocks: column, used })
    column = []
    used = 0
  }

  while (remaining.length && columns.length < COLUMNS_PER_PAGE) {
    const next = remaining[0]
    const space = COLUMN_CAP - used

    if (!next.items.length) {
      if (next.total <= space || !column.length) {
        column.push({ section: next.section, continued: false, items: [] })
        used += next.total
        remaining.shift()
        continue
      }
      closeColumn()
      continue
    }

    if (next.total <= space) {
      column.push({ section: next.section, continued: false, items: next.items.map((entry) => entry.item) })
      used += next.total
      remaining.shift()
      continue
    }

    if (space >= MIN_PIECE && next.total > COLUMN_CAP) {
      // A section taller than a whole column has to be cut. The cut goes as deep as the
      // column allows, so a two-column section fills exactly two columns instead of
      // spilling a short remainder into a third.
      const limit = Math.min(space, COLUMN_CAP)
      let best: { score: number; take: number } | null = null
      let running = next.headHeight
      for (let index = 0; index < next.items.length; index += 1) {
        running += next.items[index].height
        const tail =
          next.headHeight +
          next.items.slice(index + 1).reduce((total, entry) => total + entry.height, 0) +
          SECTION_GAP
        if (running <= limit && running >= MIN_PIECE && tail >= MIN_PIECE) {
          if (!best || running >= best.score) best = { score: running, take: index + 1 }
        }
      }
      if (best) {
        const taken = next.items.slice(0, best.take)
        column.push({
          section: next.section,
          continued: false,
          items: taken.map((entry) => entry.item),
        })
        used += next.headHeight + taken.reduce((total, entry) => total + entry.height, 0) + SECTION_GAP
        closeColumn()
        const left = next.items.slice(best.take)
        remaining[0] = {
          section: next.section,
          headHeight: next.headHeight,
          items: left,
          total: next.headHeight + left.reduce((total, entry) => total + entry.height, 0) + SECTION_GAP,
        }
        continue
      }
    }

    if (column.length) {
      closeColumn()
      continue
    }

    let take = 0
    let height = next.headHeight
    while (take < next.items.length && height + next.items[take].height <= COLUMN_CAP) {
      height += next.items[take].height
      take += 1
    }
    if (take === 0) take = 1
    column.push({ section: next.section, continued: false, items: next.items.slice(0, take).map((entry) => entry.item) })
    closeColumn()
    const left = next.items.slice(take)
    if (left.length) {
      remaining[0] = {
        section: next.section,
        headHeight: next.headHeight,
        items: left,
        total: next.headHeight + left.reduce((total, entry) => total + entry.height, 0) + SECTION_GAP,
      }
    } else {
      remaining.shift()
    }
  }

  if (column.length) columns.push({ blocks: column, used })
  return { columns, rest: remaining }
}

interface MenuPage {
  columns: PackedColumn[]
  used: number
  card: boolean
}

function layout(sections: MenuPrintSection[], heights: MenuHeights): MenuPage[] {
  const pages: MenuPage[] = []
  let queue = prepare(sections, heights)
  let guard = 0
  while (queue.length && guard < 40) {
    guard += 1
    const { columns, rest } = packPage(queue)
    if (!columns.length) break
    // Where the last column ended, so the info card can fill what is left of it.
    const used = columns[columns.length - 1]?.used ?? 0
    pages.push({ columns, used, card: false })
    queue = rest
  }
  if (!pages.length) pages.push({ columns: [], used: 0, card: false })

  // The card takes the first place that has room for it: the leftover of the last column
  // of the first page, otherwise of the last page. That is how the printed sheets have
  // always looked - the card sits under the last column of the page, not on a page of its own.
  const first = pages[0]
  if (COLUMN_CAP - first.used >= CARD_MIN) first.card = true
  else {
    const lastPage = pages[pages.length - 1]
    if (COLUMN_CAP - lastPage.used >= CARD_MIN) lastPage.card = true
    else if (pages.length === 1) first.card = true
  }
  return pages
}

// --- the finished sheet ------------------------------------------------------

const PIN_ICON =
  '<svg viewBox="0 0 24 24" fill="none" stroke="#1F7A45" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M12 21s7-6.1 7-11a7 7 0 1 0-14 0c0 4.9 7 11 7 11z"/><circle cx="12" cy="10" r="2.4"/></svg>'
const PHONE_ICON =
  '<svg viewBox="0 0 24 24" fill="none" stroke="#1F7A45" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M4.5 3.5h3.2l1.7 4.3-2.2 1.4a12.4 12.4 0 0 0 5.9 5.9l1.4-2.2 4.3 1.7v3.2a1.6 1.6 0 0 1-1.8 1.6A16.6 16.6 0 0 1 2.9 5.3a1.6 1.6 0 0 1 1.6-1.8z"/></svg>'

function aboutCard(input: MenuPrintInput): string {
  const { shop } = input
  const total = countProducts(input.sections)
  const names = input.sections
    .filter((section) => !section.isAddons)
    .slice(0, 4)
    .map((section) => section.name)
  // The line under the shop's name is the shop's own categories and its own product count,
  // so it stays true for every shop without anyone writing it by hand.
  const blurb = `${names.join('، ')} — أكثر من ${total} صنف على المنيو.`
  const qr = input.qrSvg.replace(/width="[^"]*"/, 'width="100%"').replace(/height="[^"]*"/, 'height="100%"')
  return (
    '<div class="about"><div class="glow"></div><div class="bar"></div>' +
    `<div class="qbox">${qr}</div>` +
    '<div class="cap">امسح الكود تطلب من المنيو أونلاين</div>' +
    '<div class="mid"><div class="rule"></div>' +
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
    '<div class="head">' +
    `<img class="logo" src="${esc(logo)}" alt="">` +
    `<div class="titles"><h1>${esc(shop.nameAr)}</h1>` +
    (shop.nameEn ? `<div class="en">${esc(shop.nameEn)}</div>` : '') +
    '</div>' +
    '<div class="meta">' +
    (shop.phone ? `<div class="tel">${esc(shop.phone)}</div>` : '') +
    (shop.address ? `<div>${esc(shop.address)}</div>` : '') +
    '</div></div>'
  )
}

function pageHtml(input: MenuPrintInput, page: MenuPage, index: number, total: number): string {
  const columns = page.columns.map((column) => {
    const inner = column.blocks
      .map((block) => sectionBodyHtml(block.section, block.items, block.continued, input.baseUrl))
      .join('')
    return `<div class="col">${inner}</div>`
  })
  // The card goes inside the last column that the page filled, so it grows into the space
  // left under it instead of floating at the bottom of the page.
  if (page.card) {
    const last = columns.length - 1
    if (last >= 0) columns[last] = columns[last].replace(/<\/div>$/, `${aboutCard(input)}</div>`)
    else columns.push(`<div class="col">${aboutCard(input)}</div>`)
  }
  while (columns.length < COLUMNS_PER_PAGE) columns.push('<div class="col"></div>')
  return (
    '<section class="page">' +
    headerHtml(input) +
    `<div class="cols">${columns.join('')}</div>` +
    '<div class="foot">' +
    `<div>${esc(input.shop.address ?? '')}</div><div class="mid"></div>` +
    `<div class="pn">${index + 1} / ${total}</div></div>` +
    '</section>'
  )
}

/** The finished, print-ready sheet for this shop. */
export function renderHtml(input: MenuPrintInput, heights: MenuHeights): string {
  const pages = layout(input.sections, heights)
  const body = pages.map((page, index) => pageHtml(input, page, index, pages.length)).join('')
  return document_(body, '', input.baseUrl)
}

export function pageCount(input: MenuPrintInput, heights: MenuHeights): number {
  return layout(input.sections, heights).length
}

// --- the stylesheet ----------------------------------------------------------

const STYLE = `
@page { size: 420mm 297mm; margin: 0 }
*{box-sizing:border-box;margin:0;padding:0}
html,body{font-family:'Noto Kufi Arabic',sans-serif;-webkit-font-smoothing:antialiased}
body{background:#FBF7EA;color:#17331F}
@font-face{font-family:'Noto Kufi Arabic';font-weight:400;font-style:normal;font-display:block;
  src:url('/fonts/noto-kufi-arabic-400.woff2') format('woff2')}
@font-face{font-family:'Noto Kufi Arabic';font-weight:700 900;font-style:normal;font-display:block;
  src:url('/fonts/noto-kufi-arabic-700.woff2') format('woff2')}
.page{width:420mm;height:297mm;position:relative;overflow:hidden;
  background:repeating-linear-gradient(135deg, rgba(46,158,91,.055) 0 7mm, rgba(46,158,91,0) 7mm 14mm), #FBF7EA;
  padding:8mm 9mm 6mm;display:flex;flex-direction:column;break-after:page}
.page:last-child{break-after:auto}
.head{display:flex;align-items:center;gap:6mm;border-bottom:1.2mm solid #1F7A45;padding-bottom:3.5mm}
.logo{width:26mm;height:26mm;border-radius:50%;background:#fff;border:1mm solid #1F7A45;object-fit:contain;padding:1mm}
.titles{flex:1}
.titles h1{font-size:27pt;font-weight:800;color:#14502C;line-height:1.1}
.titles .en{font-size:10.5pt;letter-spacing:.22em;color:#2E7D4F;text-transform:uppercase;margin-top:1.2mm}
.meta{text-align:left;font-size:8.4pt;color:#2C4A36;line-height:1.5;max-width:110mm}
.meta .tel{display:inline-block;background:#1F7A45;color:#fff;font-size:13pt;font-weight:800;
  padding:1.6mm 5mm;border-radius:9mm;direction:ltr;letter-spacing:.04em;margin-bottom:1.6mm}
.cols{height:240mm;display:flex;flex-direction:row;gap:5mm}
.col{flex:1;min-width:0;display:flex;flex-direction:column;border-left:.25mm dotted rgba(31,122,69,.28)}
.col:last-child{border-left:0}
.cat{margin-bottom:2.2mm}
.cathead{break-after:avoid;display:flex;align-items:center;gap:2.4mm;background:linear-gradient(90deg,#1F7A45,#2E9E5B);
  color:#fff;border-radius:2mm;padding:1.2mm 2.2mm;margin-bottom:1.2mm}
.cathead img{width:8mm;height:8mm;border-radius:50%;background:#fff;object-fit:cover;border:.4mm solid rgba(255,255,255,.8)}
.cathead .t{flex:1}
.cathead .t b{font-size:11pt;font-weight:800;display:block;line-height:1.15}
.cathead .t span{font-size:6.2pt;letter-spacing:.06em;opacity:.85;display:block;line-height:1.2}
.cathead .ph{width:8mm;height:8mm;border-radius:50%;background:rgba(31,122,69,.15);flex:none;display:block}
.cathead.cont{background:rgba(31,122,69,.13);color:#14502C;padding:.7mm 2mm;margin-bottom:1.2mm}
.cathead.cont .t b{font-size:8.6pt;color:#14502C}
.cathead.cont .t span{color:#2E7D4F;opacity:.9}
.cont{font-style:normal;font-size:6pt;font-weight:700;color:#2E7D4F;margin-inline-start:2mm;vertical-align:middle}
.subhead{break-after:avoid;font-size:7.6pt;font-weight:800;color:#1F7A45;border-bottom:.3mm solid rgba(31,122,69,.35);
  margin:.9mm 0 .6mm;padding-bottom:.4mm}
.prow{break-inside:avoid;display:flex;align-items:center;gap:1.4mm;padding:.7mm 0 .55mm;border-bottom:.2mm dotted rgba(31,122,69,.22)}
.pname{flex:1;min-width:0}
.pname b{font-size:8.0pt;font-weight:700;color:#17331F;display:block;line-height:1.2}
.pname span{font-size:5.0pt;color:#5C7A66;display:block;line-height:1.2;direction:ltr;text-align:right}
.chips{display:flex;gap:.9mm;flex:none;width:43.2mm;justify-content:flex-start}
.chips i{width:9.9mm;border-radius:1.2mm;padding:.5mm .4mm .6mm;text-align:center;font-style:normal;
  display:flex;flex-direction:column;align-items:center;justify-content:center;line-height:1}
.chips i u{text-decoration:none;font-size:4.9pt;color:rgba(255,255,255,.92);font-weight:700;letter-spacing:.03em}
.chips i b{font-size:7.7pt;font-weight:800;color:#fff}
.c0{background:#E0421C}.c1{background:#F06A22}.c2{background:#F79133}.c3{background:#FBAF3E}
.cg{background:#1F7A45}
.season{font-style:normal;font-size:4.9pt;font-weight:800;color:#8A6A2F;background:#FFF0D2;
  border:.18mm solid #E6C48A;border-radius:1mm;padding:.2mm 1mm;margin-inline-start:1.2mm;white-space:nowrap;vertical-align:middle}
.addons{border:.45mm solid rgba(31,122,69,.5);border-radius:2.5mm;padding:2.4mm;background:rgba(255,255,255,.6);break-inside:avoid}
.addons .prow{justify-content:space-between}
.addons .chips{width:auto}
.addons .ah{font-size:10pt;font-weight:800;color:#14502C;margin-bottom:1.2mm}
.addons .ah span{font-size:6.2pt;color:#2E7D4F;font-weight:700;letter-spacing:.06em;display:inline-block;margin-inline-start:2.5mm;vertical-align:middle}
.foot{display:flex;align-items:center;justify-content:space-between;gap:4mm;border-top:.5mm solid rgba(31,122,69,.5);
  padding-top:2mm;margin-top:auto;font-size:7.6pt;color:#2C4A36}
.foot .pn{font-weight:800;color:#1F7A45;direction:ltr}
.foot .mid{flex:1;text-align:center;color:#5C7A66;font-size:7pt}
.about{flex:1;position:relative;overflow:hidden;display:flex;flex-direction:column;align-items:center;justify-content:center;
  gap:2.4mm;border-radius:4mm;padding:3mm 3mm 3mm;
  background:linear-gradient(160deg,#ffffff 0%,#F4FAF4 55%,#EAF4EC 100%);
  border:.25mm solid rgba(31,122,69,.22);
  box-shadow:0 1.6mm 4mm rgba(20,80,44,.13), inset 0 0 0 .6mm rgba(255,255,255,.7)}
.about .glow{position:absolute;width:46mm;height:46mm;border-radius:50%;
  background:radial-gradient(circle at 50% 50%, rgba(46,158,91,.20), rgba(46,158,91,0) 70%);
  top:-14mm;left:-14mm;pointer-events:none}
.about .bar{position:absolute;top:0;right:0;left:0;height:1.6mm;
  background:linear-gradient(90deg,#1F7A45,#2E9E5B 55%,#F7A23B);border-radius:4mm 4mm 0 0}
.qbox{width:34mm;height:34mm;background:#fff;padding:1.3mm;border-radius:2.4mm;margin:0 auto;
  border:.25mm solid rgba(31,122,69,.28);box-shadow:0 .8mm 2.2mm rgba(20,80,44,.12);position:relative;z-index:1}
.qbox svg{width:100%;height:100%;display:block}
.cap{font-size:5.8pt;color:#2E7D4F;font-weight:700;text-align:center;line-height:1.4;letter-spacing:.02em}
.rule{height:.35mm;width:16mm;border-radius:1mm;background:linear-gradient(90deg,rgba(31,122,69,0),#2E9E5B,rgba(31,122,69,0));margin:1mm 0 .6mm}
.bt{font-size:8.6pt;font-weight:800;color:#14502C;text-align:center;line-height:1.3}
.mid{display:flex;flex-direction:column;align-items:center;gap:.6mm;width:100%}
.desc{font-size:6.3pt;color:#3B5C46;text-align:center;line-height:1.6;margin:0 .5mm}
.contact{width:100%;display:flex;flex-direction:column;gap:1.1mm;border-top:.2mm dotted rgba(31,122,69,.35);padding-top:1.8mm}
.line{display:flex;align-items:flex-start;gap:1.4mm;font-size:5.9pt;color:#2C4A36;line-height:1.4}
.line svg{width:3.1mm;height:3.1mm;flex:none;margin-top:.2mm}
.line em{font-style:normal;font-weight:800;color:#1F7A45;direction:ltr;unicode-bidi:embed;font-size:6.4pt}
.measure-page{height:auto}
.measure-cols{display:block;height:auto;width:96.75mm}
.measure-cols .col{width:96.75mm}
.measure-cols .cat{margin-bottom:0}
`

function document_(body: string, extraClass: string, base?: string): string {
  const style = base
    ? STYLE.replace(/url\('(\/[^']+)'\)/g, (_match, path: string) => `url('${abs(path, base)}')`)
    : STYLE
  return (
    '<!doctype html><html dir="rtl" lang="ar">' +
    `<head><meta charset="utf-8"><title>المنيو</title><style>${style}</style></head>` +
    `<body class="${extraClass}">${body}</body></html>`
  )
}

