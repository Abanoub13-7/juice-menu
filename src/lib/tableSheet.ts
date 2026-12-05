/**
 * The printable sheet of table cards.
 *
 * A4 portrait, 3 x 4 = 12 cards per page, each 63 x 68 mm inside dashed cut
 * guides: the shop's name, the table number, the code, and one line telling the
 * guest what the code is for. Built on a canvas and handed over as a PDF the
 * owner downloads, because the browser's own print dialog on his phone ignores
 * the page box and would print at whatever size it likes.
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

const MARGIN = 46
const GAP = 20
const COLS = 3
const ROWS = 4
const PER_PAGE = COLS * ROWS

const CARD_W = (CANVAS_W - MARGIN * 2 - GAP * (COLS - 1)) / COLS
const CARD_H = (CANVAS_H - MARGIN * 2 - GAP * (ROWS - 1)) / ROWS

const INK = '#20352a'
const MUTED = '#667367'
const CUT = '#c9c2b4'

export interface TableSheetInput {
  slug: string
  shopNameAr: string
  shopNameEn?: string | null
  tables: number[]
  /** Where the codes point. Defaults to this browser's own origin. */
  origin?: string
}

function tableUrl(origin: string, slug: string, table: number): string {
  return `${origin}/s/${slug}?table=${table}`
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image()
    image.onload = () => resolve(image)
    image.onerror = () => reject(new Error('qr-image'))
    image.src = src
  })
}

/** Shrinks the type until the line fits the card, so a long shop name never spills. */
function fitText(ctx: CanvasRenderingContext2D, text: string, size: number, maxWidth: number, weight = 700): number {
  let current = size
  ctx.font = `${weight} ${current}px ${SANS}`
  while (current > 12 && ctx.measureText(text).width > maxWidth) {
    current -= 1
    ctx.font = `${weight} ${current}px ${SANS}`
  }
  return current
}

function dashedCard(ctx: CanvasRenderingContext2D, x: number, y: number) {
  ctx.save()
  ctx.strokeStyle = CUT
  ctx.lineWidth = 2
  ctx.setLineDash([11, 9])
  const r = 14
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.lineTo(x + CARD_W - r, y)
  ctx.quadraticCurveTo(x + CARD_W, y, x + CARD_W, y + r)
  ctx.lineTo(x + CARD_W, y + CARD_H - r)
  ctx.quadraticCurveTo(x + CARD_W, y + CARD_H, x + CARD_W - r, y + CARD_H)
  ctx.lineTo(x + r, y + CARD_H)
  ctx.quadraticCurveTo(x, y + CARD_H, x, y + CARD_H - r)
  ctx.lineTo(x, y + r)
  ctx.quadraticCurveTo(x, y, x + r, y)
  ctx.closePath()
  ctx.stroke()
  ctx.restore()
}

async function drawCard(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  table: number,
  qr: HTMLImageElement,
  input: TableSheetInput,
) {
  dashedCard(ctx, x, y)

  const centerX = x + CARD_W / 2
  const inner = CARD_W - 34
  ctx.textAlign = 'center'
  ctx.direction = 'rtl'
  ctx.fillStyle = INK

  // Shop name, Arabic, then the English one under it when the shop has one.
  const nameSize = fitText(ctx, input.shopNameAr, 27, inner)
  ctx.font = `700 ${nameSize}px ${SANS}`
  ctx.fillText(input.shopNameAr, centerX, y + 42)

  if (input.shopNameEn) {
    ctx.direction = 'ltr'
    const enSize = fitText(ctx, input.shopNameEn, 17, inner, 500)
    ctx.font = `500 ${enSize}px ${SANS}`
    ctx.fillStyle = MUTED
    ctx.fillText(input.shopNameEn, centerX, y + 66)
    ctx.fillStyle = INK
    ctx.direction = 'rtl'
  }

  // The table number is the one thing a guest and a barista both look for.
  ctx.font = `800 58px ${SANS}`
  ctx.fillText(`طاولة ${table}`, centerX, y + 132)

  const qrSize = 208
  ctx.drawImage(qr, centerX - qrSize / 2, y + 148, qrSize, qrSize)

  ctx.font = `500 21px ${SANS}`
  ctx.fillStyle = MUTED
  ctx.fillText('امسح الكود واطلب من طاولتك', centerX, y + CARD_H - 26)
  ctx.fillStyle = INK
}

/** One JPEG data URL per page, at the size the PDF carries. */
export async function renderTableSheetPages(input: TableSheetInput): Promise<string[]> {
  const origin = input.origin ?? window.location.origin
  const tables = input.tables.length ? input.tables : [1]

  // A font that never resolves still leaves a usable page.
  await Promise.race([document.fonts?.ready, new Promise((resolve) => window.setTimeout(resolve, 3000))])

  const codes = new Map<number, HTMLImageElement>()
  for (const table of tables) {
    const dataUrl = await QRCode.toDataURL(tableUrl(origin, input.slug, table), {
      margin: 1,
      width: 640,
      errorCorrectionLevel: 'M',
      color: { dark: '#000000', light: '#ffffff' },
    })
    codes.set(table, await loadImage(dataUrl))
  }

  const pages: string[] = []
  const pageCount = Math.ceil(tables.length / PER_PAGE)

  for (let page = 0; page < pageCount; page += 1) {
    const canvas = document.createElement('canvas')
    canvas.width = CANVAS_W
    canvas.height = CANVAS_H
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('no-canvas')

    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, CANVAS_W, CANVAS_H)
    ctx.textBaseline = 'alphabetic'

    const slice = tables.slice(page * PER_PAGE, page * PER_PAGE + PER_PAGE)
    for (let index = 0; index < slice.length; index += 1) {
      const col = index % COLS
      const row = Math.floor(index / COLS)
      const x = MARGIN + col * (CARD_W + GAP)
      const y = MARGIN + row * (CARD_H + GAP)
      const qr = codes.get(slice[index])
      if (qr) await drawCard(ctx, x, y, slice[index], qr, input)
    }

    // A line at the foot of the page: which shop, and which sheet of the set.
    ctx.font = `500 17px ${SANS}`
    ctx.fillStyle = MUTED
    ctx.textAlign = 'center'
    ctx.direction = 'rtl'
    // A bare 1/2 rather than "page 1 of 2": the numbers stay in one run and cannot
    // swap places when the line is laid out right to left.
    const label = pageCount > 1 ? `${input.shopNameAr} · ${page + 1}/${pageCount}` : input.shopNameAr
    ctx.fillText(label, CANVAS_W / 2, CANVAS_H - 20)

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
