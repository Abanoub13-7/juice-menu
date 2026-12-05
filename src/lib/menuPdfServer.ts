/**
 * Renders one shop's A3 menu to a PDF, on the server.
 *
 * The sheet is laid out by a real browser engine here rather than by the visitor's print
 * dialog: that is what pins the page box to 420x297mm, keeps the text as text, and lets the
 * owner tap once and receive the file. The measuring pass is the same one the page used to
 * do - the rows are laid out once at the column width, their heights are read, and the
 * packer places them in columns - so the sheet is identical to the design it was approved in.
 */

import QRCode from 'qrcode'
import {
  buildMenuSections,
  menuPaletteFor,
  measureHtml,
  pageCount,
  renderHtml,
  type MenuHeights,
  type MenuPrintInput,
  type MenuPrintShop,
} from './menuPrint'

export interface MenuSource {
  /** The bundle from get_menu_bundle: the shop row, its catalog, categories and add-ons. */
  shop: Record<string, unknown>
  catalog: Record<string, unknown>[]
  categories: Record<string, unknown>[]
  addons: Record<string, unknown>[]
}

export interface MenuPdfResult {
  pdf: Uint8Array
  pages: number
  /** One JPEG data URL per page, for the preview the owner approves before downloading. */
  previews?: string[]
  /** The finished sheet and its measurements, kept for tests that inspect the layout. */
  html?: string
  heights?: MenuHeights
}

const A3_WIDTH = '420mm'
const A3_HEIGHT = '297mm'

function text(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null
}

/** Builds the input the sheet needs from the shop's own rows. */
export async function menuInputFrom(source: MenuSource, shopId: string, baseUrl: string): Promise<MenuPrintInput> {
  const shop: MenuPrintShop = {
    id: shopId,
    nameAr: text(source.shop.name_ar) ?? shopId,
    nameEn: text(source.shop.name_en),
    phone: text(source.shop.phone),
    address: text(source.shop.address),
    logoUrl: text(source.shop.logo_url),
    currencyLabel: text(source.shop.currency_label) ?? 'ج.م',
  }
  const sections = buildMenuSections({
    shop: source.shop,
    catalog: source.catalog,
    categories: source.categories,
    addons: source.addons,
    size_labels: [],
  })
  const menuUrl = `${baseUrl.replace(/\/$/, '')}/s/${shopId}`
  // The code is drawn here rather than taken from the page, so the server render carries it
  // even when nothing is open in a browser. Level H keeps it readable behind the card's frame.
  const qrSvg = await QRCode.toString(menuUrl, {
    type: 'svg',
    margin: 0,
    errorCorrectionLevel: 'H',
    width: 512,
  })
  const palette = menuPaletteFor(
    text(source.shop.brand_color),
    (source.shop.theme_overrides as Record<string, string> | null) ?? undefined,
  )
  return { shop, sections, palette, qrSvg, menuUrl, baseUrl }
}

function launchOptions(serverless: boolean, chromiumArgs: string[]) {
  return {
    args: serverless ? chromiumArgs : ['--no-sandbox', '--disable-gpu', '--font-render-hinting=none'],
    defaultViewport: { width: 1588, height: 1123 },
    executablePath: serverless
      ? undefined
      : process.env.CHROME_PATH || '/usr/bin/google-chrome',
    headless: true as const,
  }
}

/**
 * Section photos are printed at 15mm, so a 960px file would be embedded at several times the
 * size it is drawn at - which is most of the PDF's weight. Each photo is measured and redrawn
 * once at the size it is actually printed, and a photo too small to sit large in the band is
 * marked so the sheet frames it smaller instead of stretching it into mush.
 */
async function prepareImages(
  page: { evaluate: <T>(fn: (list: string[]) => Promise<T>, list: string[]) => Promise<T> },
  input: MenuPrintInput,
): Promise<void> {
  const urls = Array.from(
    new Set(
      input.sections
        .map((section) => section.imageUrl)
        .filter((url): url is string => Boolean(url)),
    ),
  )
  if (!urls.length) return
  // A category photo can be stored as a path on the app itself, and the measuring page has no
  // origin of its own, so every path is made absolute before the browser is asked for it.
  const absolute = (url: string) =>
    /^(https?:|data:|blob:)/i.test(url) || !input.baseUrl
      ? url
      : url.startsWith('/')
        ? `${input.baseUrl.replace(/\/$/, '')}${url}`
        : url
  // The logo is left exactly as uploaded: it is a cut-out with a transparent background, and
  // redrawing it through a canvas would flatten that transparency onto black.
  const all = urls.map(absolute)
  const prepared = await page.evaluate(async (list: string[]) => {
    const out: Record<string, { src: string; small: boolean }> = {}
    await Promise.all(
      list.map(
        (url) =>
          new Promise<void>((resolve) => {
            const image = new Image()
            image.crossOrigin = 'anonymous'
            image.onload = () => {
              const longest = Math.max(image.naturalWidth, image.naturalHeight)
              const target = 220
              const scale = Math.min(1, target / Math.max(1, longest))
              const width = Math.max(1, Math.round(image.naturalWidth * scale))
              const height = Math.max(1, Math.round(image.naturalHeight * scale))
              const canvas = document.createElement('canvas')
              canvas.width = width
              canvas.height = height
              const context = canvas.getContext('2d')
              if (context) {
                context.drawImage(image, 0, 0, width, height)
                try {
                  out[url] = { src: canvas.toDataURL('image/jpeg', 0.86), small: longest < 300 }
                } catch {
                  // a photo the page is not allowed to read stays as it is
                }
              }
              resolve()
            }
            // An SVG here is a flat illustration, not a photograph: in a 15mm frame it reads
            // as an empty box, so the band shows the category initial instead.
            image.onerror = () => {
              // A photo that will not load leaves no frame at all, never an empty white box.
              out[url] = { src: '', small: false }
              resolve()
            }
            image.src = url
          }),
      ),
    )
    return out
  }, all)
  input.sections = input.sections.map((section) => {
    const ready = section.imageUrl ? prepared[absolute(section.imageUrl)] : undefined
    if (!ready) return section
    if (!ready.src) return { ...section, imageUrl: '' }
    return { ...section, imageUrl: ready.src, imageSmall: ready.small }
  })
}

/** Fonts and photos have to be in place before anything is measured or printed. */
async function settle(page: { evaluate: <T>(fn: () => Promise<T>) => Promise<T> }): Promise<void> {
  await page.evaluate(async () => {
    try {
      await (document as Document & { fonts?: FontFaceSet }).fonts?.ready
    } catch {
      // no font set on this engine: the stylesheet's fallback applies
    }
    await Promise.all(
      Array.from(document.images).map(
        (image) =>
          new Promise<void>((resolve) => {
            if (image.complete) return resolve()
            image.addEventListener('load', () => resolve(), { once: true })
            image.addEventListener('error', () => resolve(), { once: true })
          }),
      ),
    )
  })
}

/** Prints the shop's sheet: measure, pack, then hand back the finished PDF. */
export async function buildMenuPdf(input: MenuPrintInput, withPreviews = false): Promise<MenuPdfResult> {
  // Loaded here rather than at module scope: the browser binaries are only needed once a
  // sheet is actually being printed, and an import-time failure must not take the endpoint
  // down before it can say what went wrong.
  const serverless = Boolean(process.env.AWS_LAMBDA_FUNCTION_NAME || process.env.VERCEL)
  const puppeteer = (await import('puppeteer-core')).default
  const chromium = (await import('@sparticuz/chromium')).default
  const options = launchOptions(serverless, chromium.args)
  const browser = await puppeteer.launch({
    ...options,
    executablePath: serverless ? await chromium.executablePath() : options.executablePath,
  })
  try {
    const page = await browser.newPage()
    await prepareImages(page, input)
    await page.setContent(measureHtml(input), { waitUntil: 'load', timeout: 25000 })
    await settle(page)
    const heights = (await page.evaluate(() => {
      const map: Record<string, number> = {}
      document.querySelectorAll('[data-h]').forEach((element) => {
        const id = (element as HTMLElement).dataset.h
        if (id) map[id] = element.getBoundingClientRect().height
      })
      return map
    })) as MenuHeights
    const pages = pageCount(input, heights)
    const html = renderHtml(input, heights)
    await page.setContent(html, { waitUntil: 'load', timeout: 25000 })
    await settle(page)
    const previews = withPreviews
      ? await (async () => {
          await page.setViewport({ width: 1588, height: 1123, deviceScaleFactor: 0.72 })
          const shots: string[] = []
          const elements = await page.$$('.page')
          for (const element of elements) {
            const shot = await element.screenshot({ type: 'jpeg', quality: 78, encoding: 'base64' })
            shots.push(`data:image/jpeg;base64,${shot}`)
          }
          return shots
        })()
      : undefined
    const pdf = await page.pdf({
      width: A3_WIDTH,
      height: A3_HEIGHT,
      printBackground: true,
      preferCSSPageSize: true,
      margin: { top: '0', right: '0', bottom: '0', left: '0' },
    })
    return { pdf: new Uint8Array(pdf), pages, previews, html, heights }
  } finally {
    await browser.close().catch(() => undefined)
  }
}
