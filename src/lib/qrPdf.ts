/**
 * A printable A4 page for one shop's QR code, built in the browser with no
 * dependency: the whole card (Arabic text included, drawn by the browser so it is
 * shaped correctly) is painted on a canvas, and the PDF page is that one image.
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

function loadSvg(svg: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image()
    image.onload = () => resolve(image)
    image.onerror = () => reject(new Error('qr-image'))
    image.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg)
  })
}

function fitFont(ctx: CanvasRenderingContext2D, text: string, maxWidth: number, start: number, weight: string, family: string) {
  let size = start
  do {
    ctx.font = `${weight} ${size}px ${family}`
    if (ctx.measureText(text).width <= maxWidth) break
    size -= 2
  } while (size > 14)
  return size
}

async function drawCard(input: QrPdfInput): Promise<string> {
  const canvas = document.createElement('canvas')
  canvas.width = CANVAS_W
  canvas.height = CANVAS_H
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('no-canvas')

  const sans = '"Tajawal", "Reem Kufi", "Segoe UI", "Noto Naskh Arabic", sans-serif'

  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, CANVAS_W, CANVAS_H)

  // outer frame
  ctx.strokeStyle = '#e8e0d2'
  ctx.lineWidth = 6
  ctx.strokeRect(60, 60, CANVAS_W - 120, CANVAS_H - 120)

  // header band
  ctx.fillStyle = '#062822'
  ctx.fillRect(60, 60, CANVAS_W - 120, 230)

  ctx.textAlign = 'center'
  ctx.textBaseline = 'alphabetic'
  ctx.direction = 'rtl'
  ctx.fillStyle = '#f5f0e4'
  fitFont(ctx, input.nameAr, CANVAS_W - 240, 74, 'bold', sans)
  ctx.fillText(input.nameAr, CANVAS_W / 2, 170)
  if (input.nameEn) {
    ctx.direction = 'ltr'
    ctx.fillStyle = '#d4a94f'
    fitFont(ctx, input.nameEn, CANVAS_W - 260, 44, 'normal', sans)
    ctx.fillText(input.nameEn, CANVAS_W / 2, 232)
  }

  // the QR itself
  const qr = await loadSvg(input.qrSvg)
  const qrSize = 760
  ctx.drawImage(qr, (CANVAS_W - qrSize) / 2, 380, qrSize, qrSize)

  // call to action
  ctx.direction = 'rtl'
  ctx.fillStyle = '#20352a'
  fitFont(ctx, 'امسح الكود لعرض المنيو', CANVAS_W - 240, 60, 'bold', sans)
  ctx.fillText('امسح الكود لعرض المنيو', CANVAS_W / 2, 1250)

  // the address, so the page still works if the QR is damaged
  ctx.direction = 'ltr'
  ctx.fillStyle = '#2f805e'
  fitFont(ctx, input.url, CANVAS_W - 240, 40, 'bold', 'ui-monospace, SFMono-Regular, Menlo, monospace')
  ctx.fillText(input.url, CANVAS_W / 2, 1330)

  ctx.fillStyle = '#8a9187'
  ctx.font = `30px ${sans}`
  ctx.fillText(input.slug, CANVAS_W / 2, 1400)

  ctx.fillStyle = '#c9c2b3'
  ctx.font = `26px ${sans}`
  ctx.fillText('juice-menu', CANVAS_W / 2, CANVAS_H - 130)

  return canvas.toDataURL('image/jpeg', 0.95)
}

function jpegBytes(dataUrl: string): Uint8Array {
  const base64 = dataUrl.slice(dataUrl.indexOf(',') + 1)
  const binary = atob(base64)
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
      `/Resources<</XObject<</Im0 4 0 R>>>>/Contents 5 0 R>>\nendobj\n`,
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

/** Draws the card, wraps it in a PDF and hands the file to the browser. */
export async function exportShopQrPdf(input: QrPdfInput): Promise<void> {
  const dataUrl = await drawCard(input)
  const blob = buildPdf(jpegBytes(dataUrl), CANVAS_W, CANVAS_H)
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = `qr-${input.slug}.pdf`
  document.body.appendChild(link)
  link.click()
  link.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 5000)
}

/** The markup of the QR code rendered on the page, ready to be drawn on a canvas. */
export function serializeQrSvg(host: HTMLElement | null): string | null {
  const svg = host?.querySelector('svg')
  if (!svg) return null
  const clone = svg.cloneNode(true) as SVGElement
  clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg')
  if (!clone.getAttribute('width')) clone.setAttribute('width', '256')
  if (!clone.getAttribute('height')) clone.setAttribute('height', '256')
  return new XMLSerializer().serializeToString(clone)
}
