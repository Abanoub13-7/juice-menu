/**
 * The printable QR poster for one shop.
 *
 * The base is the shop owner's own artwork (public/images/qr-poster.jpg): an empty white
 * rounded frame where the code goes, the SCAN TO VIEW MENU block under it, and clear space
 * above the frame. Nothing is baked into it - no code, no mark, no name - so the poster is
 * composed here: the shop's own code inside the frame, its own logo above it, and its own
 * name between the two - the Arabic name on the arc, the English one under it. Every shop's
 * poster comes out of this one path.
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

/**
 * The clear band above the frame. The artwork's leaves and the orange slice stay outside
 * it: measured across y 180..460 the free width is never narrower than x 280..800, so a
 * 400 px block on the frame's centre line sits in empty background.
 */
const FRAME_CX = FRAME.x + FRAME.w / 2
const LOGO = { cx: FRAME_CX, cy: 215, size: 234 }
/**
 * The name rides a circular arc over the frame rather than a straight line. The arc spans a
 * fixed angle, so a short name and a long one both curve by the same amount and the curve
 * reads as deliberate instead of as a slightly bent line; the apex sits high enough to clear
 * the mark above it and the ends land clear of the frame's top border.
 */
const NAME = { cx: FRAME_CX, apex: 396, halfAngle: 60, maxWidth: 560, maxSize: 58 }

/**
 * The English name, on one straight line under the Arabic one and above the frame. The band
 * between the arc and the frame's top border is the only clear space left at that height, so
 * the line is sized to it: long names shrink until they fit, and a name that will not fit at
 * the smallest size is cut short rather than pushed over the frame.
 */
const NAME_EN = { baseline: 444, maxWidth: 470, maxSize: 30, minSize: 15, curvature: 60 }

/**
 * Where everything sits on the poster, in the artwork's own pixels. The editor moves these
 * numbers; the renderer below is the only thing that draws them, so the preview and the
 * exported PDF cannot drift apart.
 */
export interface PosterItem {
  x: number
  y: number
  size: number
  show: boolean
}

export interface PosterNameItem extends PosterItem {
  /** false lays the name on a straight line; true bends it round the arc. */
  arc: boolean
  /** Half of the arc's sweep, in degrees. Larger is a deeper curve. */
  curvature: number
}

export interface PosterLayout {
  logo: PosterItem
  qr: PosterItem
  nameAr: PosterNameItem
  nameEn: PosterNameItem
}

/** The poster's own size in the artwork's pixels, which every layout number is measured in. */
export const POSTER_BASE = { w: BASE.w, h: BASE.h }

/**
 * Keeps a saved arrangement usable: a missing key, a bad number or a wrong type falls back to
 * that element's default, so a layout saved by an older version still opens.
 */
export function normalisePosterLayout(value: unknown): PosterLayout {
  const base = defaultPosterLayout()
  if (!value || typeof value !== 'object') return base
  const raw = value as Record<string, unknown>
  const num = (input: unknown, fallback: number) => (typeof input === 'number' && Number.isFinite(input) ? input : fallback)
  const read = (key: keyof PosterLayout) => {
    const entry = raw[key]
    if (!entry || typeof entry !== 'object') return null
    return entry as Record<string, unknown>
  }
  const plain = (key: 'logo' | 'qr'): PosterItem => {
    const source = read(key)
    const fallback = base[key]
    if (!source) return { ...fallback }
    return {
      x: num(source.x, fallback.x),
      y: num(source.y, fallback.y),
      size: num(source.size, fallback.size),
      show: typeof source.show === 'boolean' ? source.show : fallback.show,
    }
  }
  const named = (key: 'nameAr' | 'nameEn'): PosterNameItem => {
    const source = read(key)
    const fallback = base[key]
    if (!source) return { ...fallback }
    return {
      x: num(source.x, fallback.x),
      y: num(source.y, fallback.y),
      size: num(source.size, fallback.size),
      show: typeof source.show === 'boolean' ? source.show : fallback.show,
      arc: typeof source.arc === 'boolean' ? source.arc : fallback.arc,
      curvature: num(source.curvature, fallback.curvature),
    }
  }
  return { logo: plain('logo'), qr: plain('qr'), nameAr: named('nameAr'), nameEn: named('nameEn') }
}

export function defaultPosterLayout(): PosterLayout {
  return {
    logo: { x: LOGO.cx, y: LOGO.cy, size: LOGO.size, show: true },
    qr: { x: FRAME_CX, y: FRAME.y + FRAME.h / 2, size: Math.min(FRAME.w, FRAME.h) * 0.78, show: true },
    nameAr: { x: NAME.cx, y: NAME.apex, size: NAME.maxSize, show: true, arc: true, curvature: NAME.halfAngle },
    nameEn: { x: NAME.cx, y: NAME_EN.baseline, size: NAME_EN.maxSize, show: true, arc: false, curvature: NAME_EN.curvature },
  }
}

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

const svgCache = new Map<string, HTMLImageElement>()
const logoCache = new Map<string, CanvasImageSource>()

function loadSvg(svg: string): Promise<HTMLImageElement> {
  // decoding the code's SVG is the most expensive thing in a redraw, so it is decoded once
  const cached = svgCache.get(svg)
  if (cached) return Promise.resolve(cached)
  return new Promise((resolve, reject) => {
    const image = new Image()
    image.onload = () => {
      svgCache.set(svg, image)
      resolve(image)
    }
    image.onerror = () => reject(new Error('qr-image'))
    image.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg)
  })
}

/** The shop's mark with its rim peeled and its empty canvas trimmed, worked out once per URL. */
async function loadLogoSource(url: string): Promise<CanvasImageSource> {
  const cached = logoCache.get(url)
  if (cached) return cached
  const image = await loadImage(url)
  const src = logoSource(image)
  logoCache.set(url, src)
  return src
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

/**
 * The shop's mark in the clear space above the frame. Both logo files are already cut out
 * with transparency, so it is drawn straight onto the artwork: no plate, no box, nothing
 * around it that would read as pasted on.
 */
/**
 * Peels the light rim off a logo's own edge, so a mark that was cut out with a white
 * sticker outline sits on the artwork without a pale edge around it. Only light pixels that
 * touch the transparent outside are removed, so white inside the mark - lettering, the
 * ribbon's own paper - stays where it is.
 */
function trimLightRim(canvas: HTMLCanvasElement, passes: number): void {
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) return
  const { width, height } = canvas
  const image = ctx.getImageData(0, 0, width, height)
  const d = image.data
  // the sticker border these marks were cut out with is neutral - white paper plus the grey
  // shadow line inside it - so neutral and not dark is what gets peeled, and the mark's own
  // colours (the green, the orange, the red ribbon) stay
  const light = (i: number) => {
    const r = d[i]
    const g = d[i + 1]
    const b = d[i + 2]
    const hi = Math.max(r, g, b)
    const lo = Math.min(r, g, b)
    return hi - lo < 30 && lo > 90
  }
  const gone = new Uint8Array(width * height)
  for (let pass = 0; pass < passes; pass += 1) {
    const kill: number[] = []
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const p = y * width + x
        if (gone[p] || d[p * 4 + 3] < 24 || !light(p * 4)) continue
        const outside =
          (x > 0 && (gone[p - 1] || d[(p - 1) * 4 + 3] < 24)) ||
          (x < width - 1 && (gone[p + 1] || d[(p + 1) * 4 + 3] < 24)) ||
          (y > 0 && (gone[p - width] || d[(p - width) * 4 + 3] < 24)) ||
          (y < height - 1 && (gone[p + width] || d[(p + width) * 4 + 3] < 24))
        if (outside) kill.push(p)
      }
    }
    if (!kill.length) break
    for (const p of kill) gone[p] = 1
  }
  for (let p = 0; p < gone.length; p += 1) if (gone[p]) d[p * 4 + 3] = 0
  ctx.putImageData(image, 0, 0)
}

/**
 * Drops a wordmark strip that sits under the drawing. A supplied logo often carries its own
 * name on a white band below the mark; at poster size that band reads as a smudge, and it
 * repeats the name the poster already sets underneath. The band, its outline and its red
 * lettering are flooded out from the bottom edge of each column and stop at the drawing's own
 * colours, so a mark with nothing trailing under it comes out untouched. Specks left floating
 * where the lettering was are cleared afterwards.
 */
function dropBottomTagline(canvas: HTMLCanvasElement): void {
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) return
  const { width, height } = canvas
  const image = ctx.getImageData(0, 0, width, height)
  const d = image.data
  const MIN_ALPHA = 8
  const bandLike = (i: number) => {
    const r = d[i]
    const g = d[i + 1]
    const b = d[i + 2]
    const hi = Math.max(r, g, b)
    const lo = Math.min(r, g, b)
    if (hi - lo < 45) return true
    if (r > 110 && r - g > 60 && r - b > 60) return true
    if (lo > 150 && r >= g && r >= b) return true
    return false
  }
  const seen = new Uint8Array(width * height)
  const stack: number[] = []
  let drawn = 0
  for (let x = 0; x < width; x += 1) {
    for (let y = height - 1; y >= 0; y -= 1) {
      const p = y * width + x
      if (d[p * 4 + 3] <= MIN_ALPHA) continue
      drawn += 1
      if (bandLike(p * 4)) {
        seen[p] = 1
        stack.push(p)
      }
      break
    }
  }
  // a band runs under most of the mark's own width; a mark whose lower edge is its own
  // drawing seeds only a few columns, and those few are not worth risking a bite out of it
  if (!drawn || stack.length < drawn * 0.6) return
  while (stack.length) {
    const p = stack.pop() as number
    d[p * 4 + 3] = 0
    const x = p % width
    const y = (p - x) / width
    const near = [
      x > 0 ? p - 1 : -1,
      x < width - 1 ? p + 1 : -1,
      y > 0 ? p - width : -1,
      y < height - 1 ? p + width : -1,
    ]
    for (const q of near) {
      if (q < 0 || seen[q] || d[q * 4 + 3] <= MIN_ALPHA) continue
      if (!bandLike(q * 4)) continue
      seen[q] = 1
      stack.push(q)
    }
  }
  const keep = new Uint8Array(width * height)
  for (let p = 0; p < width * height; p += 1) if (d[p * 4 + 3] > MIN_ALPHA) keep[p] = 1
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const p = y * width + x
      if (!keep[p]) continue
      let around = 0
      for (let dy = -2; dy <= 2; dy += 1) {
        for (let dx = -2; dx <= 2; dx += 1) {
          if (!dx && !dy) continue
          const nx = x + dx
          const ny = y + dy
          if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue
          if (keep[ny * width + nx]) around += 1
        }
      }
      if (around < 4) d[p * 4 + 3] = 0
    }
  }
  ctx.putImageData(image, 0, 0)
}

/**
 * Trims a mark to its own ink. Logo files differ in how much empty canvas they carry around
 * the drawing, so without this the same box size gives one shop a mark twice the size of
 * another's; cropping first means every shop's mark lands at the same visual size.
 */
function cropToMark(canvas: HTMLCanvasElement): HTMLCanvasElement {
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) return canvas
  const { width, height } = canvas
  const d = ctx.getImageData(0, 0, width, height).data
  let l = width
  let r = -1
  let t = height
  let b = -1
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (d[(y * width + x) * 4 + 3] < 40) continue
      if (x < l) l = x
      if (x > r) r = x
      if (y < t) t = y
      if (y > b) b = y
    }
  }
  if (r < l || b < t) return canvas
  const out = document.createElement('canvas')
  out.width = r - l + 1
  out.height = b - t + 1
  const octx = out.getContext('2d')
  if (!octx) return canvas
  octx.drawImage(canvas, l, t, out.width, out.height, 0, 0, out.width, out.height)
  return out
}

/** The mark with its light rim gone and its empty canvas trimmed, or the plain image if its
 * pixels cannot be read. */
function logoSource(logo: HTMLImageElement): CanvasImageSource {
  try {
    const canvas = document.createElement('canvas')
    canvas.width = logo.naturalWidth || logo.width
    canvas.height = logo.naturalHeight || logo.height
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    if (!ctx) return logo
    ctx.drawImage(logo, 0, 0)
    trimLightRim(canvas, 16)
    dropBottomTagline(canvas)
    return cropToMark(canvas)
  } catch {
    return logo
  }
}

function drawLogo(ctx: CanvasRenderingContext2D, src: CanvasImageSource, box: { x: number; y: number; size: number }) {
  const sw = (src as HTMLCanvasElement).width || 0
  const sh = (src as HTMLCanvasElement).height || 0
  const ratio = sw && sh ? sw / sh : 1
  const size = box.size
  const w = ratio > 1 ? size : size * ratio
  const h = ratio > 1 ? size / ratio : size
  ctx.drawImage(src, box.x - w / 2, box.y - h / 2, w, h)
}

/**
 * The shop's name along a circular arc above the frame, in the artwork's own green, plain
 * lettering with nothing around it. The shaped line is drawn once and then laid on the arc
 * column by column, so the Arabic joins survive and the letters keep even spacing along the
 * curve with the baseline following it.
 */
function drawName(ctx: CanvasRenderingContext2D, name: string, item: PosterNameItem, rtl: boolean) {
  let size = item.size
  ctx.font = `700 ${size}px ${SANS}`
  const wide = ctx.measureText(name).width || 1
  if (wide > NAME.maxWidth) size = Math.max(12, Math.floor((size * NAME.maxWidth) / wide))

  ctx.font = `700 ${size}px ${SANS}`
  const width = Math.ceil(ctx.measureText(name).width) || 1
  const pad = 24
  const line = document.createElement('canvas')
  line.width = width + pad * 2
  line.height = Math.ceil(size * 2.4)
  const lineCtx = line.getContext('2d')
  if (!lineCtx) throw new Error('no-canvas')
  lineCtx.font = `700 ${size}px ${SANS}`
  lineCtx.direction = rtl ? 'rtl' : 'ltr'
  lineCtx.textAlign = 'center'
  lineCtx.textBaseline = 'alphabetic'
  lineCtx.fillStyle = DESIGN_GREEN
  const baselineY = line.height / 2 + size * 0.35
  lineCtx.fillText(name, line.width / 2, baselineY)

  // the shaped line carries padding and an advance wider than the ink, so the arc is laid
  // over the ink box itself; otherwise the lettering only ever uses the middle of the angle
  // and the curve comes out far shallower than the one asked for
  const ink = line.getContext('2d', { willReadFrequently: true })
  if (!ink) throw new Error('no-canvas')
  const pixels = ink.getImageData(0, 0, line.width, line.height).data
  let left = line.width
  let right = -1
  let top = line.height
  let bottom = -1
  for (let y = 0; y < line.height; y += 1) {
    for (let x = 0; x < line.width; x += 1) {
      if (pixels[(y * line.width + x) * 4 + 3] < 24) continue
      if (x < left) left = x
      if (x > right) right = x
      if (y < top) top = y
      if (y > bottom) bottom = y
    }
  }
  if (right < left || bottom < top) return
  const inkW = right - left + 1
  const inkH = bottom - top + 1

  const half = inkW / 2
  const maxAngle = (Math.max(0, Math.min(89, item.curvature)) * Math.PI) / 180
  const R = half / Math.sin(maxAngle)
  const centreY = item.y - R

  ctx.save()
  for (let i = 0; i < inkW; i += 1) {
    const angle = ((i - inkW / 2) / inkW) * maxAngle
    const px = item.x + R * Math.sin(angle)
    const py = centreY + R * Math.cos(angle)
    ctx.save()
    ctx.translate(px, py)
    ctx.rotate(-angle)
    ctx.drawImage(line, left + i, top, 1, inkH, -0.7, top - baselineY, 1.5, inkH)
    ctx.restore()
  }
  ctx.restore()
}

/** The name on one straight line, centred on the item's own point. */
function drawNameFlat(ctx: CanvasRenderingContext2D, name: string, item: PosterItem, rtl: boolean) {
  const text = name.trim()
  if (!text) return
  ctx.save()
  ctx.font = `700 ${item.size}px ${SANS}`
  ctx.direction = rtl ? 'rtl' : 'ltr'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'alphabetic'
  ctx.fillStyle = DESIGN_GREEN
  ctx.fillText(text, item.x, item.y)
  ctx.restore()
}

async function drawInto(canvas: HTMLCanvasElement, layout: PosterLayout, input: QrPdfInput): Promise<void> {
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) throw new Error('no-canvas')

  // The artwork is 3:4 and the page is A4, so it is drawn to cover the page and the few
  // pixels of overflow come off the left and right edges, where only background sits.
  const scale = Math.max(canvas.width / BASE.w, canvas.height / BASE.h)
  const dx = (canvas.width - BASE.w * scale) / 2
  const dy = (canvas.height - BASE.h * scale) / 2
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.clearRect(0, 0, canvas.width, canvas.height)
  ctx.setTransform(scale, 0, 0, scale, dx, dy)

  const poster = await loadPoster()
  ctx.drawImage(poster, 0, 0, BASE.w, BASE.h)

  try {
    await document.fonts?.ready
  } catch {
    // a font that never resolves still leaves a usable page
  }

  if (layout.qr.show) {
    try {
      const qr = await loadSvg(input.qrSvg)
      const modules = svgModules(input.qrSvg)
      // a whole number of modules keeps every module the same width at any size
      const size = Math.max(40, layout.qr.size)
      const modulePx = modules > 0 ? Math.max(1, Math.round(size / modules)) : 0
      const side = modulePx > 0 ? modulePx * modules : Math.round(size)
      ctx.imageSmoothingEnabled = false
      ctx.drawImage(qr, Math.round(layout.qr.x - side / 2), Math.round(layout.qr.y - side / 2), side, side)
      ctx.imageSmoothingEnabled = true
    } catch {
      // a code that will not load leaves the poster without one rather than failing
    }
  }

  // the shop's mark; without one the platform's stands in
  if (layout.logo.show) {
    try {
      drawLogo(ctx, await loadLogoSource(input.logoUrl || PLATFORM_LOGO), layout.logo)
    } catch {
      // a logo that will not load leaves the clear space it was going to stand on
    }
  }

  if (layout.nameAr.show) {
    if (layout.nameAr.arc) drawName(ctx, input.nameAr, layout.nameAr, true)
    else drawNameFlat(ctx, input.nameAr, layout.nameAr, true)
  }
  if (layout.nameEn.show && input.nameEn) {
    if (layout.nameEn.arc) drawName(ctx, input.nameEn, layout.nameEn, false)
    else drawNameFlat(ctx, input.nameEn, layout.nameEn, false)
  }
}

/** The poster as a JPEG data URL, at the size the PDF carries. */
export async function renderPoster(
  layout: PosterLayout,
  input: QrPdfInput,
  width = CANVAS_W,
  height = CANVAS_H,
): Promise<string> {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  await drawInto(canvas, layout, input)
  return canvas.toDataURL('image/jpeg', 0.95)
}

/** Draws into a canvas the caller owns, for the live preview. */
export async function drawPosterPreview(
  canvas: HTMLCanvasElement,
  layout: PosterLayout,
  input: QrPdfInput,
): Promise<void> {
  await drawInto(canvas, layout, input)
}

/** The finished poster as a single-page A4 PDF. */
export async function posterPdfBlob(layout: PosterLayout, input: QrPdfInput): Promise<Blob> {
  const dataUrl = await renderPoster(layout, input)
  return buildPdf(jpegBytes(dataUrl), CANVAS_W, CANVAS_H)
}

/** Hands the poster to the browser as qr-<slug>.pdf. */
export async function downloadPosterPdf(layout: PosterLayout, input: QrPdfInput): Promise<void> {
  const blob = await posterPdfBlob(layout, input)
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = `qr-${input.slug}.pdf`
  document.body.appendChild(link)
  link.click()
  link.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 10000)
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

/** Draws the poster as it comes by default and hands the PDF to the browser. */
export async function exportShopQrPdf(input: QrPdfInput): Promise<void> {
  await downloadPosterPdf(defaultPosterLayout(), input)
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
