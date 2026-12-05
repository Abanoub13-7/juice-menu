/**
 * Turns one shop's rows into the sheet's input: the shop block, the sections, the palette
 * derived from the shop's own colours, and the QR code for the shop's online menu.
 *
 * This is the part of the print path that runs anywhere - in the browser for the print
 * dialog, and in the renderer on the server - so it holds no browser or server code.
 */

import QRCode from 'qrcode'
import { buildMenuSections, menuPaletteFor, type MenuPrintInput, type MenuPrintShop } from './menuPrint'

export interface MenuSource {
  /** The bundle from get_menu_bundle: the shop row, its catalog, categories and add-ons. */
  shop: Record<string, unknown>
  catalog: Record<string, unknown>[]
  categories: Record<string, unknown>[]
  addons: Record<string, unknown>[]
}

function text(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null
}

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
