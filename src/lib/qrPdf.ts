/**
 * The printable QR poster for one shop.
 *
 * The artwork is the poster the shop owner approved (public/images/qr-poster.png, an A4
 * page rendered at 150 dpi so 1 canvas pixel is 1 page pixel). It is drawn unchanged;
 * the only things painted on top are the shop's own name on the ribbon and its own code
 * inside the white card, both where the artwork already put them. Everything else -
 * colours, logo, product photography, the SCAN TO VIEW MENU line - is the artwork.
 */

export interface QrPdfInput {
  nameAr: string
  nameEn?: string
  slug: string
  url: string
  /** The serialized <svg> of the QR code as it appears on the page. */
  qrSvg: string
}

const PAGE_W = 595.28
const PAGE_H = 841.89
const CANVAS_W = 1240
const CANVAS_H = 1754

const POSTER_URL = '/images/qr-poster.png'

// Measured on the artwork, in page pixels.
const CARD_INNER = { x: 386, y: 724, w: 470, h: 441 }
const QR_BOX = { x: 421, y: 744, size: 400 }
const NAME_BAND = { x: 424, y: 634, w: 388, h: 72 }
const NAME_RED = '#e80000'

/**
 * The ribbon's own curve, measured on the artwork: its bottom edge is a parabola with the
 * lowest point at x=620, and the white band narrows towards the ends. The name rides that
 * curve instead of sitting on a straight line.
 */
const RIBBON = { cx: 620, bottom: 708, curve: 0.0009, usable: 378, fill: 0.95 }
const SANS = '"Tajawal", "Reem Kufi", "Segoe UI", "Noto Naskh Arabic", sans-serif'

let posterPromise: Promise<HTMLImageElement> | null = null

function loadPoster(): Promise<HTMLImageElement> {
  if (!posterPromise) {
    posterPromise = new Promise((resolve, reject) => {
      const image = new Image()
      image.onload = () => resolve(image)
      image.onerror = () => {
        posterPromise = null
        reject(new Error('poster-image'))
      }
      image.src = POSTER_URL
    })
  }
  return posterPromise
}

function loadSvg(svg: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image()
    image.onload = () => resolve(image)
    image.onerror = () => reject(new Error('qr-image'))
    image.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg)
  })
}

/** Module count of the code, so it lands on whole pixels and stays crisp in print. */
function svgModules(svg: string): number {
  const viewBox = /viewBox="0 0 ([\d.]+) ([\d.]+)"/.exec(svg)
  if (!viewBox) return 0
  const size = Math.round(Number(viewBox[1]))
  return Number.isFinite(size) && size > 0 && size < 200 ? size : 0
}

/** The ribbon's lower edge at x, in page pixels. */
function ribbonBottom(x: number) {
  return RIBBON.bottom - RIBBON.curve * (x - RIBBON.cx) ** 2
}

/**
 * Writes the shop name along the ribbon: the shaped line is drawn once and then bent
 * column by column onto the ribbon's curve, so Arabic joining survives the bend. The size
 * is measured against the ribbon, not fixed, so a long name shrinks instead of spilling.
 */
function drawName(ctx: CanvasRenderingContext2D, name: string) {
  ctx.font = `800 100px ${SANS}`
  const at100 = ctx.measureText(name).width || 1
  const size = Math.max(16, Math.min(66, Math.round((RIBBON.usable * RIBBON.fill * 100) / at100)))

  ctx.font = `800 ${size}px ${SANS}`
  const width = Math.ceil(ctx.measureText(name).width)
  const height = Math.ceil(size * 2)
  const pad = 24
  const line = document.createElement('canvas')
  line.width = width + pad * 2
  line.height = height
  const lineCtx = line.getContext('2d')
  if (!lineCtx) throw new Error('no-canvas')
  lineCtx.font = `800 ${size}px ${SANS}`
  lineCtx.direction = 'rtl'
  lineCtx.textAlign = 'center'
  lineCtx.textBaseline = 'alphabetic'
  lineCtx.fillStyle = NAME_RED
  lineCtx.fillText(name, line.width / 2, height / 2)

  // the baseline rides the ribbon, sitting the descenders inside the white band
  const descender = size * 0.3
  const left = RIBBON.cx - width / 2 - pad
  for (let i = 0; i < line.width; i += 1) {
    const destX = left + i
    const baseline = ribbonBottom(destX) - descender
    ctx.drawImage(line, i, 0, 1, height, destX, baseline - height / 2, 1.6, height)
  }
}

/** Paints the artwork's own code out of the card, leaving the card and its border alone. */
function clearArtworkCode(ctx: CanvasRenderingContext2D) {
  const { x, y, w, h } = CARD_INNER
  const image = ctx.getImageData(x, y, w, h)
  const data = image.data
  for (let i = 0; i < data.length; i += 4) {
    if (data[i] < 235 || data[i + 1] < 235 || data[i + 2] < 235) {
      data[i] = 255
      data[i + 1] = 255
      data[i + 2] = 255
      data[i + 3] = 255
    }
  }
  ctx.putImageData(image, x, y)
}

/** Paints the artwork's own shop name out of the ribbon; the green outline stays. */
function clearArtworkName(ctx: CanvasRenderingContext2D) {
  const { x, y, w, h } = NAME_BAND
  const image = ctx.getImageData(x, y, w, h)
  const data = image.data
  for (let i = 0; i < data.length; i += 4) {
    const r = data[i]
    const g = data[i + 1]
    // the name is red ink on white, so every red or pink pixel in the band is the old
    // name; the ribbon's own outline and the cream around it are green-dominant
    if (r > g + 6) {
      data[i] = 255
      data[i + 1] = 255
      data[i + 2] = 255
      data[i + 3] = 255
    }
  }
  ctx.putImageData(image, x, y)
}

async function drawPoster(input: QrPdfInput): Promise<string> {
  const canvas = document.createElement('canvas')
  canvas.width = CANVAS_W
  canvas.height = CANVAS_H
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) throw new Error('no-canvas')

  const poster = await loadPoster()
  ctx.drawImage(poster, 0, 0, CANVAS_W, CANVAS_H)

  clearArtworkCode(ctx)
  clearArtworkName(ctx)

  // the shop's name, where the artwork has the ribbon
  try {
    await document.fonts?.ready
  } catch {
    // a font that never resolves still leaves a usable page
  }
  drawName(ctx, input.nameAr)

  // the shop's own code, inside the white card, on whole modules
  const qr = await loadSvg(input.qrSvg)
  const modules = svgModules(input.qrSvg)
  const side = modules > 0 ? Math.floor(QR_BOX.size / modules) * modules : QR_BOX.size
  const left = QR_BOX.x + Math.round((QR_BOX.size - side) / 2)
  const top = QR_BOX.y + Math.round((QR_BOX.size - side) / 2)
  ctx.drawImage(qr, left, top, side, side)

  return canvas.toDataURL('image/jpeg', 0.95)
}

function jpegBytes(dataUrl: string): Uint8Array {
  const binary = atob(dataUrl.slice(dataUrl.indexOf(',') + 1))
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i)
  return bytes
}

/** Wraps one JPEG into a single-page A4 PDF. */
function buildPdf(jpeg: Uint8Array, width: number, height: number): Blob {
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

  offsets[1] = position
  write('1 0 obj\n<</Type/Catalog/Pages 2 0 R>>\nendobj\n')

  offsets[2] = position
  write('2 0 obj\n<</Type/Pages/Kids[3 0 R]/Count 1>>\nendobj\n')

  offsets[3] = position
  write(
    `3 0 obj\n<</Type/Page/Parent 2 0 R/MediaBox[0 0 ${PAGE_W} ${PAGE_H}]` +
      '/Resources<</XObject<</Im0 4 0 R>>>>/Contents 5 0 R>>\nendobj\n',
  )

  offsets[4] = position
  write(
    `4 0 obj\n<</Type/XObject/Subtype/Image/Width ${width}/Height ${height}` +
      `/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/DCTDecode/Length ${jpeg.length}>>\nstream\n`,
  )
  write(jpeg)
  write('\nendstream\nendobj\n')

  const content = `q ${PAGE_W} 0 0 ${PAGE_H} 0 0 cm /Im0 Do Q`
  offsets[5] = position
  write(`5 0 obj\n<</Length ${content.length}>>\nstream\n${content}\nendstream\nendobj\n`)

  const startxref = position
  let xref = 'xref\n0 6\n0000000000 65535 f \n'
  for (let i = 1; i <= 5; i += 1) {
    xref += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`
  }
  write(xref)
  write(`trailer\n<</Size 6/Root 1 0 R>>\nstartxref\n${startxref}\n%%EOF\n`)

  // The parts are byte arrays; TS models Uint8Array's buffer as possibly shared.
  return new Blob(parts as unknown as BlobPart[], { type: 'application/pdf' })
}

/** Draws the poster and hands the PDF to the browser as qr-<slug>.pdf. */
export async function exportShopQrPdf(input: QrPdfInput): Promise<void> {
  const dataUrl = await drawPoster(input)
  const blob = buildPdf(jpegBytes(dataUrl), CANVAS_W, CANVAS_H)
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = `qr-${input.slug}.pdf`
  document.body.appendChild(link)
  link.click()
  link.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 10000)
}

/** The rendered <svg> of the QR on the page, ready to be drawn into the poster. */
export function serializeQrSvg(host: HTMLElement | null): string | null {
  const svg = host?.querySelector('svg')
  if (!svg) return null
  const clone = svg.cloneNode(true) as SVGSVGElement
  clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg')
  if (!clone.getAttribute('width')) clone.setAttribute('width', '512')
  if (!clone.getAttribute('height')) clone.setAttribute('height', '512')
  return new XMLSerializer().serializeToString(clone)
}
