/**
 * The printable QR poster for one shop.
 *
 * The base is the shop owner's own artwork (public/images/qr-poster.jpg): an empty white
 * rounded frame where the code goes, the SCAN TO VIEW MENU block under it, and clear space
 * above the frame. Nothing is baked into it - no code, no mark, no name - so the poster is
 * composed here: the shop's own code inside the frame, its own logo above it, and its own
 * name between the two. Every shop's poster comes out of this one path.
 */

export interface QrPdfInput {
  nameAr: string
  nameEn?: string
  slug: string
  url: string
  /** The serialized <svg> of the QR code as it appears on the page. */
  qrSvg: string
  /** The shop's own logo. Without one the poster carries the platform's. */
  logoUrl?: string | null
}

const PAGE_W = 595.28
const PAGE_H = 841.89
const CANVAS_W = 1240
const CANVAS_H = 1754

const POSTER_URL = '/images/qr-poster.jpg'

/** The base artwork's own size, in its pixels. */
const BASE = { w: 1086, h: 1448 }

/**
 * Measured on the artwork rather than eyeballed: the frame's white interior runs x 329..762
 * by y 480..1016 (434 x 537), and the green border around it is 13 px thick at the sides
 * and 16 px at the top and bottom, so its outer box is x 316..775 by y 464..1032. The code
 * is sized from the interior, which keeps the frame's own white as the quiet zone on all
 * four sides and off the green border.
 */
const FRAME = { x: 329, y: 480, w: 434, h: 537 }
const QUIET_MODULES = 4

/**
 * The clear band above the frame. The artwork's leaves and the orange slice stay outside
 * it: measured across y 180..460 the free width is never narrower than x 280..800, so a
 * 400 px block on the frame's centre line sits in empty background.
 */
const FRAME_CX = FRAME.x + FRAME.w / 2
const LOGO = { cx: FRAME_CX, cy: 278, size: 150, pad: 20 }
const NAME = { cx: FRAME_CX, top: 383, bottom: 456, maxWidth: 660 }

/** The green the artwork itself draws its frame and its SCAN TO VIEW line in. */
const DESIGN_GREEN = '#06660f'
const PLATFORM_LOGO = '/store-logo.png'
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

/** Module count of the code, so it lands on whole modules and stays crisp in print. */
function svgModules(svg: string): number {
  const viewBox = /viewBox="0 0 ([\d.]+) ([\d.]+)"/.exec(svg)
  if (!viewBox) return 0
  const size = Math.round(Number(viewBox[1]))
  return Number.isFinite(size) && size > 0 && size < 200 ? size : 0
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image()
    image.crossOrigin = 'anonymous'
    image.onload = () => resolve(image)
    image.onerror = () => reject(new Error('logo-image'))
    image.src = src
  })
}

function rounded(
  ctx: CanvasRenderingContext2D,
  rx: number,
  ry: number,
  rw: number,
  rh: number,
  radius: number,
) {
  const r = Math.min(radius, rh / 2, rw / 2)
  ctx.beginPath()
  ctx.moveTo(rx + r, ry)
  ctx.arcTo(rx + rw, ry, rx + rw, ry + rh, r)
  ctx.arcTo(rx + rw, ry + rh, rx, ry + rh, r)
  ctx.arcTo(rx, ry + rh, rx, ry, r)
  ctx.arcTo(rx, ry, rx + rw, ry, r)
  ctx.closePath()
}

/**
 * The shop's mark in the clear space above the frame, on a soft white plate so a logo with
 * its own background still reads as the shop's mark and not as a pasted rectangle.
 */
function drawLogo(ctx: CanvasRenderingContext2D, logo: HTMLImageElement) {
  const { cx, cy, size, pad } = LOGO
  ctx.save()
  ctx.shadowColor = 'rgba(24, 66, 44, 0.16)'
  ctx.shadowBlur = 26
  ctx.shadowOffsetY = 7
  rounded(ctx, cx - size / 2 - pad, cy - size / 2 - pad, size + pad * 2, size + pad * 2, 34)
  ctx.fillStyle = '#ffffff'
  ctx.fill()
  ctx.restore()

  // keep the mark's own proportions inside the square box
  const ratio = logo.width && logo.height ? logo.width / logo.height : 1
  const w = ratio > 1 ? size : size * ratio
  const h = ratio > 1 ? size / ratio : size
  ctx.drawImage(logo, cx - w / 2, cy - h / 2, w, h)
}

/**
 * The shop's name between the mark and the frame, in the artwork's own green, on one clean
 * line: the size is measured against the band, so a long name shrinks instead of spilling
 * into the decorations or onto the frame.
 */
function drawName(ctx: CanvasRenderingContext2D, name: string) {
  const maxH = NAME.bottom - NAME.top
  let size = Math.round(maxH * 0.92)
  ctx.font = `700 ${size}px ${SANS}`
  const wide = ctx.measureText(name).width || 1
  if (wide > NAME.maxWidth) size = Math.max(14, Math.floor((size * NAME.maxWidth) / wide))

  ctx.save()
  ctx.font = `700 ${size}px ${SANS}`
  ctx.direction = 'rtl'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'alphabetic'
  ctx.fillStyle = DESIGN_GREEN
  // sit the descenders inside the band instead of letting the baseline float
  ctx.fillText(name, NAME.cx, NAME.bottom - size * 0.22)
  ctx.restore()
}

async function drawPoster(input: QrPdfInput): Promise<string> {
  const canvas = document.createElement('canvas')
  canvas.width = CANVAS_W
  canvas.height = CANVAS_H
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) throw new Error('no-canvas')

  // The artwork is 3:4 and the page is A4, so it is drawn to cover the page and the few
  // pixels of overflow come off the left and right edges, where only background sits.
  const scale = Math.max(CANVAS_W / BASE.w, CANVAS_H / BASE.h)
  const dx = (CANVAS_W - BASE.w * scale) / 2
  const dy = (CANVAS_H - BASE.h * scale) / 2
  ctx.setTransform(scale, 0, 0, scale, dx, dy)

  const poster = await loadPoster()
  ctx.drawImage(poster, 0, 0, BASE.w, BASE.h)

  // The shop's own code, inside the frame's white. It is sized in page pixels as a whole
  // number of modules, so every module prints at the same width, and the white left around
  // it is the frame's own - four modules at least on every side, never on the green border.
  const qr = await loadSvg(input.qrSvg)
  const modules = svgModules(input.qrSvg)
  const frameX = FRAME.x * scale + dx
  const frameY = FRAME.y * scale + dy
  const frameW = FRAME.w * scale
  const frameH = FRAME.h * scale
  const innerPx = Math.min(frameW, frameH)
  const modulePx = modules > 0 ? Math.floor(innerPx / (modules + QUIET_MODULES * 2)) : 0
  const sidePx = modulePx > 0 ? modulePx * modules : Math.round(innerPx * 0.72)
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.imageSmoothingEnabled = false
  ctx.drawImage(
    qr,
    Math.round(frameX + (frameW - sidePx) / 2),
    Math.round(frameY + (frameH - sidePx) / 2),
    sidePx,
    sidePx,
  )
  ctx.imageSmoothingEnabled = true
  ctx.setTransform(scale, 0, 0, scale, dx, dy)

  // the shop's mark above the frame; without one the platform's stands in
  try {
    drawLogo(ctx, await loadImage(input.logoUrl || PLATFORM_LOGO))
  } catch {
    // a logo that will not load leaves the clear space it was going to stand on
  }

  // the shop's name, in the artwork's own green
  try {
    await document.fonts?.ready
  } catch {
    // a font that never resolves still leaves a usable page
  }
  drawName(ctx, input.nameAr)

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
