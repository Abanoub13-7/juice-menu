/**
 * The printable card for each table: one table per page.
 *
 * The owner hands a card to a table, so a page carries the shop's own look -
 * its logo, its name, its colour - and one code large enough to scan from
 * across the table. Built on a canvas and handed over as a PDF the owner
 * downloads, because the print dialog on his phone ignores the page box and
 * would print at whatever size it likes.
 *
 * The code itself carries the shop and the table number only. Nothing on the
 * card changes when the table closes, so the sheet is printed once.
 */
import QRCode from 'qrcode'

const CANVAS_W = 1240 // A4 at 150dpi
const CANVAS_H = 1754
const PAGE_W = 595.28 // A4 in points
const PAGE_H = 841.89
const SANS = '"Tajawal", "Reem Kufi", "Segoe UI", "Noto Naskh Arabic", sans-serif'

const INK = '#20352a'
const MUTED = '#667367'
const FALLBACK_BRAND = '#2f805e'

export interface TableSheetInput {
  slug: string
  shopNameAr: string
  shopNameEn?: string | null
  /** The shop's own colour, used for the frame, the table number and the accent. */
  brandColor?: string | null
  /** The shop's logo, drawn at the top of the page when it loads. */
  logoUrl?: string | null
  phone?: string | null
  tables: number[]
  /** Where the codes point. Defaults to this browser's own origin. */
  origin?: string
}

function tableUrl(origin: string, slug: string, table: number): string {
  return `${origin}/s/${slug}?table=${table}`
}

function loadImage(src: string, anonymous: boolean): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image()
    if (anonymous) image.crossOrigin = 'anonymous'
    image.onload = () => resolve(image)
    image.onerror = () => reject(new Error('image'))
    image.src = src
  })
}

/** Shrinks the type until the line fits, so a long shop name never spills. */
function fitText(ctx: CanvasRenderingContext2D, text: string, size: number, maxWidth: number, weight = 700): number {
  let current = size
  ctx.font = `${weight} ${current}px ${SANS}`
  while (current > 12 && ctx.measureText(text).width > maxWidth) {
    current -= 1
    ctx.font = `${weight} ${current}px ${SANS}`
  }
  return current
}

function roundedRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.lineTo(x + w - r, y)
  ctx.quadraticCurveTo(x + w, y, x + w, y + r)
  ctx.lineTo(x + w, y + h - r)
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h)
  ctx.lineTo(x + r, y + h)
  ctx.quadraticCurveTo(x, y + h, x, y + h - r)
  ctx.lineTo(x, y + r)
  ctx.quadraticCurveTo(x, y, x + r, y)
  ctx.closePath()
}

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '')
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean
  const value = Number.parseInt(full, 16)
  if (!Number.isFinite(value)) return `rgba(47,128,94,${alpha})`
  const r = (value >> 16) & 255
  const g = (value >> 8) & 255
  const b = value & 255
  return `rgba(${r},${g},${b},${alpha})`
}

async function drawPage(
  ctx: CanvasRenderingContext2D,
  table: number,
  qr: HTMLImageElement,
  logo: HTMLImageElement | null,
  brand: string,
  input: TableSheetInput,
) {
  const centerX = CANVAS_W / 2

  // The page is the shop's: a tinted bed inside a hairline frame in its colour.
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, CANVAS_W, CANVAS_H)
  const inset = 46
  roundedRect(ctx, inset, inset, CANVAS_W - inset * 2, CANVAS_H - inset * 2, 42)
  ctx.fillStyle = hexToRgba(brand, 0.06)
  ctx.fill()
  ctx.strokeStyle = hexToRgba(brand, 0.45)
  ctx.lineWidth = 3
  ctx.stroke()

  let cursor = 168

  if (logo) {
    const maxW = 520
    const maxH = 200
    const scale = Math.min(maxW / logo.width, maxH / logo.height)
    const w = logo.width * scale
    const h = logo.height * scale
    ctx.drawImage(logo, centerX - w / 2, cursor - h / 2, w, h)
    cursor += maxH / 2 + 46
  }

  ctx.textAlign = 'center'
  ctx.direction = 'rtl'
  ctx.fillStyle = INK
  const nameSize = fitText(ctx, input.shopNameAr, 62, CANVAS_W - 260)
  ctx.font = `700 ${nameSize}px ${SANS}`
  ctx.fillText(input.shopNameAr, centerX, cursor + 20)

  if (input.shopNameEn) {
    ctx.direction = 'ltr'
    const enSize = fitText(ctx, input.shopNameEn, 30, CANVAS_W - 320, 500)
    ctx.font = `500 ${enSize}px ${SANS}`
    ctx.fillStyle = MUTED
    ctx.fillText(input.shopNameEn, centerX, cursor + 68)
    ctx.direction = 'rtl'
  }

  // The table number is the one thing a guest and a barista both look for.
  ctx.fillStyle = brand
  ctx.font = `800 150px ${SANS}`
  ctx.fillText(`طاولة ${table}`, centerX, cursor + 268)

  // The code sits on its own white card so it scans whatever colour the shop uses.
  const qrSize = 600
  const cardSize = qrSize + 72
  const cardTop = cursor + 340
  roundedRect(ctx, centerX - cardSize / 2, cardTop, cardSize, cardSize, 36)
  ctx.fillStyle = '#ffffff'
  ctx.fill()
  ctx.strokeStyle = hexToRgba(brand, 0.3)
  ctx.lineWidth = 3
  ctx.stroke()
  ctx.drawImage(qr, centerX - qrSize / 2, cardTop + 36, qrSize, qrSize)

  ctx.fillStyle = INK
  ctx.font = `700 40px ${SANS}`
  ctx.fillText('امسح الكود واطلب من طاولتك', centerX, cardTop + cardSize + 96)

  ctx.fillStyle = MUTED
  ctx.font = `500 26px ${SANS}`
  if (input.phone) ctx.fillText(input.phone, centerX, cardTop + cardSize + 150)
}

/** One JPEG data URL per table, at the size the PDF carries. */
export async function renderTableSheetPages(input: TableSheetInput): Promise<string[]> {
  const origin = input.origin ?? window.location.origin
  const tables = input.tables.length ? input.tables : [1]
  const brand = input.brandColor && /^#?[0-9a-f]{3,6}$/i.test(input.brandColor.trim()) ? input.brandColor.trim() : FALLBACK_BRAND
  const brandHex = brand.startsWith('#') ? brand : `#${brand}`

  // A font that never resolves still leaves a usable page.
  await Promise.race([document.fonts?.ready, new Promise((resolve) => window.setTimeout(resolve, 3000))])

  // The logo is decoration: if it cannot be drawn the page still prints.
  let logo: HTMLImageElement | null = null
  if (input.logoUrl) {
    try {
      logo = await loadImage(input.logoUrl, true)
    } catch {
      logo = null
    }
  }

  const pages: string[] = []
  for (const table of tables) {
    const dataUrl = await QRCode.toDataURL(tableUrl(origin, input.slug, table), {
      margin: 1,
      width: 1200,
      errorCorrectionLevel: 'M',
      color: { dark: '#000000', light: '#ffffff' },
    })
    const qr = await loadImage(dataUrl, false)

    const canvas = document.createElement('canvas')
    canvas.width = CANVAS_W
    canvas.height = CANVAS_H
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('no-canvas')
    ctx.textBaseline = 'alphabetic'

    await drawPage(ctx, table, qr, logo, brandHex, input)
    pages.push(canvas.toDataURL('image/jpeg', 0.94))
  }

  return pages
}

function jpegBytes(dataUrl: string): Uint8Array {
  const binary = atob(dataUrl.slice(dataUrl.indexOf(',') + 1))
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i)
  return bytes
}

/** Wraps one JPEG per page into an A4 PDF. */
function buildPdf(pages: Uint8Array[], width: number, height: number): Blob {
  const encoder = new TextEncoder()
  const parts: Uint8Array[] = []
  const offsets: number[] = []
  let position = 0

  function write(part: string | Uint8Array) {
    const bytes = typeof part === 'string' ? encoder.encode(part) : part
    parts.push(bytes)
    position += bytes.length
  }

  write('%PDF-1.4\n')

  const pageIds = pages.map((_, index) => 3 + index * 3)
  offsets[1] = position
  write('1 0 obj\n<</Type/Catalog/Pages 2 0 R>>\nendobj\n')
  offsets[2] = position
  write(`2 0 obj\n<</Type/Pages/Kids[${pageIds.map((id) => `${id} 0 R`).join(' ')}]/Count ${pages.length}>>\nendobj\n`)

  pages.forEach((jpeg, index) => {
    const pageId = pageIds[index]
    const imageId = pageId + 1
    const contentId = pageId + 2

    offsets[pageId] = position
    write(
      `${pageId} 0 obj\n<</Type/Page/Parent 2 0 R/MediaBox[0 0 ${PAGE_W} ${PAGE_H}]` +
        `/Resources<</XObject<</Im0 ${imageId} 0 R>>>>/Contents ${contentId} 0 R>>\nendobj\n`,
    )

    offsets[imageId] = position
    write(
      `${imageId} 0 obj\n<</Type/XObject/Subtype/Image/Width ${width}/Height ${height}` +
        `/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/DCTDecode/Length ${jpeg.length}>>\nstream\n`,
    )
    write(jpeg)
    write('\nendstream\nendobj\n')

    const content = `q ${PAGE_W} 0 0 ${PAGE_H} 0 0 cm /Im0 Do Q`
    offsets[contentId] = position
    write(`${contentId} 0 obj\n<</Length ${content.length}>>\nstream\n${content}\nendstream\nendobj\n`)
  })

  const total = 3 + pages.length * 3
  const startxref = position
  let xref = `xref\n0 ${total}\n0000000000 65535 f \n`
  for (let id = 1; id < total; id += 1) {
    xref += `${String(offsets[id] ?? 0).padStart(10, '0')} 00000 n \n`
  }
  write(xref)
  write(`trailer\n<</Size ${total}/Root 1 0 R>>\nstartxref\n${startxref}\n%%EOF\n`)

  return new Blob(parts as unknown as BlobPart[], { type: 'application/pdf' })
}

export async function tableSheetPdf(input: TableSheetInput): Promise<Blob> {
  const pages = await renderTableSheetPages(input)
  return buildPdf(pages.map(jpegBytes), CANVAS_W, CANVAS_H)
}

/** Hands the sheet to the browser as tables-<slug>.pdf. */
export async function downloadTableSheet(input: TableSheetInput): Promise<void> {
  const blob = await tableSheetPdf(input)
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = `tables-${input.slug}.pdf`
  document.body.appendChild(link)
  link.click()
  link.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 10000)
}
