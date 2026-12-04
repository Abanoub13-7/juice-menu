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
  /** The shop's own logo. Without one the poster carries the platform's. */
  logoUrl?: string | null
}

const PAGE_W = 595.28
const PAGE_H = 841.89
const CANVAS_W = 1240
const CANVAS_H = 1754

const POSTER_URL = '/images/qr-poster.png'

// Measured on the artwork, in page pixels.
const CARD_WHITE = { x: 382, y: 719, w: 478, h: 448 }
// tall enough to reach the band's top edge: the old name's tall marks and the grass
// above them sit a little higher than the letters themselves
const NAME_BAND = { x: 424, y: 616, w: 388, h: 90 }
const NAME_RED = '#d8231f'

/**
 * Where the artwork has the orange tree. The tree comes out and the shop's own logo goes
 * in its place, on the cream the tree was standing on, so the poster carries the shop's
 * mark instead of ours. Quiet zone: the code keeps four modules of white on every side,
 * measured from its own module size, so it prints and scans cleanly.
 */
const LOGO_AREA = { x: 420, y: 296, w: 400, h: 306 }
const QUIET_MODULES = 4

/** The tree's footprint, and the ribbon's top edge it was standing on. */
const TREE_TOP = 296
const TREE_X0 = 430
const TREE_X1 = 815

/**
 * The ribbon's top edge, in page pixels. The artwork's own outline is visible at both ends
 * (the table below), and its dark line still shows through the grass at a few columns,
 * which puts the middle of the edge near y=626. A parabola through those points keeps the
 * banner's soft sag instead of flattening it into a tag, and meets the visible ends within
 * a pixel; outside the hidden span the measured table is used so the curls are untouched.
 */
const EDGE_HIDDEN = { from: 466, to: 790 }
const EDGE_OUTER: [number, number][] = [
  [418, 651], [422, 639], [426, 633], [430, 627], [434, 622], [438, 618], [442, 615],
  [446, 612], [450, 610], [454, 609], [458, 608], [466, 608],
  [770, 616], [774, 614], [778, 613], [782, 612], [786, 611], [790, 611],
  [794, 612], [798, 614], [802, 616], [806, 619], [810, 624], [814, 631], [818, 639], [822, 649],
]

function edgeAt(px: number): number {
  const t = px - 620
  return 626 + 0.0239 * t - 0.000604 * t * t
}

function edgeOuter(px: number): number {
  if (px <= EDGE_OUTER[0][0]) return EDGE_OUTER[0][1]
  for (let i = 1; i < EDGE_OUTER.length; i += 1) {
    const [x1, y1] = EDGE_OUTER[i]
    if (px <= x1) {
      const [x0, y0] = EDGE_OUTER[i - 1]
      return y0 + ((y1 - y0) * (px - x0)) / (x1 - x0)
    }
  }
  return EDGE_OUTER[EDGE_OUTER.length - 1][1]
}

/** Half the outline's thickness: it tapers into the artwork's thinner line at both ends. */
function edgeHalf(px: number): number {
  const d = Math.min(px - EDGE_HIDDEN.from, EDGE_HIDDEN.to - px)
  return d >= 26 ? 2.6 : 1.2 + (1.4 * Math.max(0, d)) / 26
}
const POSTER_CREAM = '#f8f8ea'
const RIBBON_GREEN = '#155215'
const PLATFORM_LOGO = '/store-logo.png'

/**
 * The ribbon's own curve, measured on the artwork: its bottom edge is a parabola with the
 * lowest point at x=620, and the white band narrows towards the ends. The name rides that
 * curve instead of sitting on a straight line.
 */
const RIBBON = { cx: 620, bottom: 706, curve: 0.00034, usable: 378, fill: 0.92 }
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
  ctx.font = `700 100px ${SANS}`
  const at100 = ctx.measureText(name).width || 1
  const size = Math.max(16, Math.min(62, Math.round((RIBBON.usable * RIBBON.fill * 100) / at100)))

  ctx.font = `700 ${size}px ${SANS}`
  const width = Math.ceil(ctx.measureText(name).width)
  const height = Math.ceil(size * 2)
  const pad = 24
  const line = document.createElement('canvas')
  line.width = width + pad * 2
  line.height = height
  const lineCtx = line.getContext('2d')
  if (!lineCtx) throw new Error('no-canvas')
  lineCtx.font = `700 ${size}px ${SANS}`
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
    ctx.drawImage(line, i, 0, 1, height, destX, baseline - height / 2, 1.25, height)
  }
}

/** Paints the artwork's own code out of the card, leaving the card and its border alone. */
function clearArtworkCode(ctx: CanvasRenderingContext2D) {
  const { x, y, w, h } = CARD_WHITE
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

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image()
    image.crossOrigin = 'anonymous'
    image.onload = () => resolve(image)
    image.onerror = () => reject(new Error('logo-image'))
    image.src = src
  })
}

/**
 * Takes the artwork's tree out and puts the shop's logo where it stood: the cream it stood
 * on is repainted, then the logo sits on a soft white plate so a logo with its own
 * background still reads as the shop's mark and not as a pasted rectangle.
 */
function drawLogo(ctx: CanvasRenderingContext2D, logo: HTMLImageElement) {
  const { x, y, w, h } = LOGO_AREA
  const box = { x: x + 12, y: y + 10, w: w - 24, h: h - 20 }
  const scale = Math.min(box.w / logo.naturalWidth, box.h / logo.naturalHeight)
  const lw = Math.max(1, Math.round(logo.naturalWidth * scale))
  const lh = Math.max(1, Math.round(logo.naturalHeight * scale))
  const lx = Math.round(box.x + (box.w - lw) / 2)
  const ly = Math.round(box.y + (box.h - lh) / 2)

  const pad = 14

  const rounded = (rx: number, ry: number, rw: number, rh: number, radius: number) => {
    const r = Math.min(radius, rh / 2, rw / 2)
    ctx.beginPath()
    ctx.moveTo(rx + r, ry)
    ctx.arcTo(rx + rw, ry, rx + rw, ry + rh, r)
    ctx.arcTo(rx + rw, ry + rh, rx, ry + rh, r)
    ctx.arcTo(rx, ry + rh, rx, ry, r)
    ctx.arcTo(rx, ry, rx + rw, ry, r)
    ctx.closePath()
  }

  // The tree comes out whole: the canopy, the grass mound and the soil under it, down to
  // the ribbon's own top edge, which the grass was sitting on top of. Above that edge the
  // poster's cream goes back; inside the band its white; and the ribbon's green outline is
  // redrawn across the span the grass had covered, so nothing of the tree is left between
  // the plate and the name.
  //
  // The band's white is filled column by column down to the artwork's own lower edge, not
  // to one flat line: the band rounds up towards both ends, and a flat fill would leave a
  // square white corner sticking out past the outline where it curls away.
  const BAND_SCAN_TOP = 596
  const BAND_SCAN_BOT = 706
  const bandW = TREE_X1 - TREE_X0 + 1
  const art = ctx.getImageData(TREE_X0, BAND_SCAN_TOP, bandW, BAND_SCAN_BOT - BAND_SCAN_TOP).data
  const at = (px: number, py: number) => {
    const i = ((py - BAND_SCAN_TOP) * bandW + (px - TREE_X0)) * 4
    return [art[i], art[i + 1], art[i + 2]] as const
  }
  /** The artwork's own green ink: the outline, and the shadow it draws inside the band. */
  const artInk = (px: number, py: number) => {
    const [r, g, b] = at(px, py)
    return 0.3 * r + 0.6 * g + 0.1 * b < 165 && g >= r && g >= b
  }
  /** The band's white. Its blue is 252; the poster's cream is 234, so cream never counts. */
  const artWhite = (px: number, py: number) => {
    const [r, g, b] = at(px, py)
    return r > 244 && g > 244 && b > 244
  }
  /**
   * How far down this column the band's white runs: the lowest white pixel the artwork has
   * here, so the fill follows the band as it rounds up towards the ends instead of ending
   * in a straight vertical edge. A thin dark line hugging the white is the artwork's own
   * inner shadow and is covered as well; a thick run is the outline and stops the fill.
   */
  const bandFloor = (px: number) => {
    let floor = -1
    for (let y = 700; y >= BAND_SCAN_TOP; y -= 1) {
      if (artWhite(px, y)) { floor = y; break }
    }
    if (floor < 0) return -1
    // The artwork draws a thin shadow line inside the band, with breaks in it, a few
    // pixels above the outline. Ink that still has white under it is that shadow, so the
    // fill goes through it; the outline is the run with no white under it, and stops the
    // fill there.
    let z = floor + 1
    while (z <= 702) {
      let gap = 0
      while (z <= 702 && !artInk(px, z) && gap <= 4) { z += 1; gap += 1 }
      if (z > 702 || gap > 4) break
      let end = z
      while (end <= 702 && artInk(px, end)) end += 1
      let below = end
      while (below <= 704 && !artWhite(px, below)) below += 1
      if (below > 703) break
      floor = end - 1
      z = end
    }
    return floor
  }

  for (let px = TREE_X0; px <= TREE_X1; px += 1) {
    const inner = px >= EDGE_HIDDEN.from && px <= EDGE_HIDDEN.to
    // inside the hidden span the outline is mine and the cream runs right up to it; outside
    // it the artwork's own outline is there, so the cream stops just above its top edge
    const edge = inner ? edgeAt(px) : edgeOuter(px)
    const thick = inner ? edgeHalf(px) * 2 : 5
    ctx.fillStyle = POSTER_CREAM
    ctx.fillRect(px, TREE_TOP, 1, edge - 1 - TREE_TOP)
    // the band's own white, from under the outline down to the artwork's lower edge
    const top = Math.round(edge + thick + 1)
    const floor = bandFloor(px)
    if (floor > top) {
      ctx.fillStyle = '#fdfcfc'
      ctx.fillRect(px, top, 1, floor - top + 1)
    }
  }
  // the outline drawn as a filled shape, so its thickness can taper into the artwork's line
  ctx.beginPath()
  for (let px = EDGE_HIDDEN.from; px <= EDGE_HIDDEN.to; px += 1) {
    const y = edgeAt(px)
    if (px === EDGE_HIDDEN.from) ctx.moveTo(px, y)
    else ctx.lineTo(px, y)
  }
  for (let px = EDGE_HIDDEN.to; px >= EDGE_HIDDEN.from; px -= 1) {
    ctx.lineTo(px, edgeAt(px) + edgeHalf(px) * 2)
  }
  ctx.closePath()
  ctx.fillStyle = RIBBON_GREEN
  ctx.fill()

  // the shop's mark on a soft white plate, so a logo with its own background still reads
  ctx.save()
  ctx.shadowColor = 'rgba(24, 66, 44, 0.14)'
  ctx.shadowBlur = 20
  ctx.shadowOffsetY = 6
  rounded(lx - pad, ly - pad, lw + pad * 2, lh + pad * 2, 30)
  ctx.fillStyle = '#ffffff'
  ctx.fill()
  ctx.restore()

  ctx.drawImage(logo, lx, ly, lw, lh)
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

  // the shop's own mark where the artwork had ours
  try {
    drawLogo(ctx, await loadImage(input.logoUrl || PLATFORM_LOGO))
  } catch {
    // a logo that will not load leaves the clean cream it was going to stand on
  }

  // the shop's name, where the artwork has the ribbon
  try {
    await document.fonts?.ready
  } catch {
    // a font that never resolves still leaves a usable page
  }
  drawName(ctx, input.nameAr)

  // the shop's own code, on whole modules, with a real quiet zone around it
  const qr = await loadSvg(input.qrSvg)
  const modules = svgModules(input.qrSvg)
  const frame = { x: CARD_WHITE.x + 8, y: CARD_WHITE.y + 8, w: CARD_WHITE.w - 16, h: CARD_WHITE.h - 16 }
  let side = frame.w
  if (modules > 0) {
    const module = Math.floor(frame.h / (modules + QUIET_MODULES * 2))
    side = module * modules
    void QUIET_MODULES
    const left = Math.round(frame.x + (frame.w - side) / 2)
    const top = Math.round(frame.y + (frame.h - side) / 2)
    ctx.drawImage(qr, left, top, side, side)
  } else {
    const left = Math.round(frame.x + (frame.w - side) / 2)
    const top = Math.round(frame.y + (frame.h - side) / 2)
    ctx.drawImage(qr, left, top, side, side)
  }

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
