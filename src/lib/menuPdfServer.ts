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
  return { shop, sections, qrSvg, menuUrl, baseUrl }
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
    await page.setContent(renderHtml(input, heights), { waitUntil: 'load', timeout: 25000 })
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
    return { pdf: new Uint8Array(pdf), pages, previews }
  } finally {
    await browser.close().catch(() => undefined)
  }
}
