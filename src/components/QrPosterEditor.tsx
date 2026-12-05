import { useCallback, useEffect, useRef, useState } from 'react'
import { ArrowUpDown, Check, Download, Redo2, RotateCcw, Save, Undo2, X } from 'lucide-react'
import {
  POSTER_BASE,
  defaultPosterLayout,
  downloadPosterPdf,
  drawPosterPreview,
  normalisePosterLayout,
  type PosterLayout,
  type QrPdfInput,
} from '../lib/qrPdf'

type ElementKey = 'logo' | 'qr' | 'nameAr' | 'nameEn'

const ELEMENTS: { key: ElementKey; label: string }[] = [
  { key: 'nameAr', label: 'الاسم العربي' },
  { key: 'nameEn', label: 'الاسم الإنجليزي' },
  { key: 'logo', label: 'اللوجو' },
  { key: 'qr', label: 'QR' },
]

const SIZES: Record<ElementKey, { min: number; max: number }> = {
  logo: { min: 60, max: 700 },
  qr: { min: 120, max: 700 },
  nameAr: { min: 14, max: 140 },
  nameEn: { min: 14, max: 140 },
}

/** The preview is drawn at this width while a finger is down, and at full width afterwards. */
const DRAG_WIDTH = 440
const STILL_WIDTH = 760
/** How close, in artwork pixels, an element has to be before it locks onto a guide. */
const SNAP = 11
const GUIDE_COLOUR = '#ff2d95'

let measureCtx: CanvasRenderingContext2D | null = null
function measure(text: string, size: number) {
  if (!measureCtx) measureCtx = document.createElement('canvas').getContext('2d')
  if (!measureCtx) return { w: text.length * size * 0.5, h: size }
  measureCtx.font = `700 ${size}px "Tajawal", "Reem Kufi", sans-serif`
  return { w: measureCtx.measureText(text).width, h: size }
}

/**
 * The poster editor: the blank design with the shop's logo, both names and the code laid on
 * it, all of them movable and resizable by hand, with either name on an arc of a chosen depth
 * or on a straight line. The preview draws through the same renderer the PDF uses.
 *
 * A finger drag never goes through React state: the layout lives in a ref while the drag runs
 * and the canvas is redrawn once per animation frame at a smaller size, so the poster follows
 * the finger instead of lagging a frame behind every event. The centring guides are drawn on
 * a second canvas laid over the preview, so they never reach the exported PDF.
 */
export default function QrPosterEditor({
  nameAr,
  nameEn,
  slug,
  url,
  qrSvg,
  logoUrl,
  savedLayout,
  onSave,
  onClose,
}: {
  nameAr: string
  nameEn: string | null
  slug: string
  url: string
  qrSvg: string
  logoUrl: string | null
  /** The arrangement saved for this shop, if it has one. */
  savedLayout?: unknown
  onSave: (layout: PosterLayout) => Promise<void>
  onClose: () => void
}) {
  const [layout, setLayout] = useState<PosterLayout>(() => normalisePosterLayout(savedLayout))
  const [selected, setSelected] = useState<ElementKey>('nameAr')
  const [exporting, setExporting] = useState(false)
  const [done, setDone] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(() => Boolean(savedLayout))
  const savedJson = useRef(JSON.stringify(normalisePosterLayout(savedLayout)))
  const [past, setPast] = useState<PosterLayout[]>([])
  const [future, setFuture] = useState<PosterLayout[]>([])
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const guideRef = useRef<HTMLCanvasElement | null>(null)
  const layoutRef = useRef<PosterLayout>(layout)
  const frameRef = useRef<number | null>(null)
  const drawToken = useRef(0)
  const dragRef = useRef<{ key: ElementKey; startX: number; startY: number; x: number; y: number } | null>(null)
  const lastEdit = useRef<{ key: string; at: number }>({ key: '', at: 0 })

  const input: QrPdfInput = {
    nameAr,
    nameEn: nameEn ?? undefined,
    slug,
    url,
    qrSvg,
    logoUrl,
  }

  const paint = useCallback(
    (width: number) => {
      if (frameRef.current !== null) window.cancelAnimationFrame(frameRef.current)
      frameRef.current = window.requestAnimationFrame(() => {
        frameRef.current = null
        const canvas = canvasRef.current
        if (!canvas) return
        if (canvas.width !== width) {
          canvas.width = width
          canvas.height = Math.round((width * POSTER_BASE.h) / POSTER_BASE.w)
        }
        const token = ++drawToken.current
        void drawPosterPreview(canvas, layoutRef.current, input).catch(() => {
          if (token === drawToken.current) setError('تعذر رسم البوستر، جرّب تحديث الصفحة')
        })
      })
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [qrSvg, logoUrl, nameAr, nameEn],
  )

  // anything that changes the layout outside a drag redraws at full width
  useEffect(() => {
    layoutRef.current = layout
    // while a finger is down the poster is redrawn small, and the release redraws it full size
    paint(dragRef.current ? DRAG_WIDTH : STILL_WIDTH)
  }, [layout, paint])

  /** Records the step for undo, unless it is another tick of the same slider. */
  function commit(next: PosterLayout, key?: string) {
    const now = Date.now()
    const sameRun = key !== undefined && lastEdit.current.key === key && now - lastEdit.current.at < 900
    if (!sameRun) {
      setPast((history) => [...history.slice(-49), layoutRef.current])
      setFuture([])
    }
    lastEdit.current = { key: key ?? '', at: now }
    layoutRef.current = next
    setLayout(next)
  }

  function undo() {
    if (!past.length) return
    const previous = past[past.length - 1]
    // the state updater runs later, so the step being stepped away from is captured now
    const current = layoutRef.current
    setPast((history) => history.slice(0, -1))
    setFuture((ahead) => [current, ...ahead].slice(0, 50))
    lastEdit.current = { key: '', at: 0 }
    layoutRef.current = previous
    setLayout(previous)
  }

  function redo() {
    if (!future.length) return
    const next = future[0]
    const current = layoutRef.current
    setFuture((ahead) => ahead.slice(1))
    setPast((history) => [...history.slice(-49), current])
    lastEdit.current = { key: '', at: 0 }
    layoutRef.current = next
    setLayout(next)
  }

  /** The lines an element can lock onto: the page's centre, the code's centre, the logo. */
  function guideLines(item: { size: number }) {
    const current = layoutRef.current
    const vertical = [POSTER_BASE.w / 2, current.qr.x]
    const horizontal = [POSTER_BASE.h / 2, current.qr.y]
    if (current.logo.show) {
      vertical.push(current.logo.x)
      horizontal.push(current.logo.y)
      // sitting just under the logo, on its own centre line
      horizontal.push(current.logo.y + current.logo.size / 2 + item.size * 0.7)
    }
    return { vertical, horizontal }
  }

  function drawGuides(vertical: number[], horizontal: number[]) {
    const canvas = guideRef.current
    if (!canvas) return
    const width = STILL_WIDTH
    const height = Math.round((width * POSTER_BASE.h) / POSTER_BASE.w)
    if (canvas.width !== width) {
      canvas.width = width
      canvas.height = height
    }
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.clearRect(0, 0, width, height)
    if (!vertical.length && !horizontal.length) return
    const scale = Math.max(width / POSTER_BASE.w, height / POSTER_BASE.h)
    const dx = (width - POSTER_BASE.w * scale) / 2
    const dy = (height - POSTER_BASE.h * scale) / 2
    ctx.setTransform(scale, 0, 0, scale, dx, dy)
    ctx.strokeStyle = GUIDE_COLOUR
    ctx.lineWidth = 2.5 / scale
    ctx.setLineDash([16 / scale, 10 / scale])
    for (const x of vertical) {
      ctx.beginPath()
      ctx.moveTo(x, 0)
      ctx.lineTo(x, POSTER_BASE.h)
      ctx.stroke()
    }
    for (const y of horizontal) {
      ctx.beginPath()
      ctx.moveTo(0, y)
      ctx.lineTo(POSTER_BASE.w, y)
      ctx.stroke()
    }
    ctx.setLineDash([])
  }

  function clearGuides() {
    const canvas = guideRef.current
    const ctx = canvas?.getContext('2d')
    if (canvas && ctx) ctx.clearRect(0, 0, canvas.width, canvas.height)
  }

  /** Where each element sits on the artwork, so a finger can pick it. */
  const boxes = useCallback(() => {
    const current = layoutRef.current
    const list: { key: ElementKey; x: number; y: number; w: number; h: number }[] = []
    const arName = measure(nameAr, current.nameAr.size)
    const enName = measure(nameEn ?? '', current.nameEn.size)
    list.push({
      key: 'nameAr',
      x: current.nameAr.x,
      y: current.nameAr.y - current.nameAr.size * 0.7,
      w: Math.max(Math.min(arName.w, 560), current.nameAr.size * 2.5),
      h: current.nameAr.size * 1.8,
    })
    if (nameEn) {
      list.push({
        key: 'nameEn',
        x: current.nameEn.x,
        y: current.nameEn.y - current.nameEn.size * 0.7,
        w: Math.max(Math.min(enName.w, 520), current.nameEn.size * 2.5),
        h: current.nameEn.size * 1.8,
      })
    }
    list.push({ key: 'logo', x: current.logo.x, y: current.logo.y, w: current.logo.size, h: current.logo.size })
    list.push({ key: 'qr', x: current.qr.x, y: current.qr.y, w: current.qr.size, h: current.qr.size })
    return list
  }, [nameAr, nameEn])

  function toBase(event: React.PointerEvent<HTMLCanvasElement>) {
    const canvas = canvasRef.current
    if (!canvas) return { x: 0, y: 0 }
    const rect = canvas.getBoundingClientRect()
    return {
      x: ((event.clientX - rect.left) / rect.width) * POSTER_BASE.w,
      y: ((event.clientY - rect.top) / rect.height) * POSTER_BASE.h,
    }
  }

  function pick(point: { x: number; y: number }): ElementKey | null {
    const current = layoutRef.current
    const shown = boxes().filter((box) => current[box.key].show)
    for (const box of shown) {
      if (
        point.x >= box.x - box.w / 2 &&
        point.x <= box.x + box.w / 2 &&
        point.y >= box.y - box.h / 2 &&
        point.y <= box.y + box.h / 2
      ) {
        return box.key
      }
    }
    // a finger that lands just beside a small element still gets it, rather than nothing
    let nearest: ElementKey | null = null
    let best = 140
    for (const box of shown) {
      const distance = Math.hypot(point.x - box.x, point.y - box.y)
      if (distance < best) {
        best = distance
        nearest = box.key
      }
    }
    return nearest
  }

  function onPointerDown(event: React.PointerEvent<HTMLCanvasElement>) {
    const point = toBase(event)
    const hit = pick(point)
    if (!hit) return
    setSelected(hit)
    const item = layoutRef.current[hit]
    dragRef.current = { key: hit, startX: point.x, startY: point.y, x: item.x, y: item.y }
    // one history step for the whole drag: the layout as it was before the finger went down
    setPast((history) => [...history.slice(-49), layoutRef.current])
    setFuture([])
    lastEdit.current = { key: 'drag', at: Date.now() }
    clearGuides()
    event.currentTarget.setPointerCapture(event.pointerId)
  }

  function onPointerMove(event: React.PointerEvent<HTMLCanvasElement>) {
    const drag = dragRef.current
    if (!drag) return
    const point = toBase(event)
    let x = Math.max(0, Math.min(POSTER_BASE.w, drag.x + (point.x - drag.startX)))
    let y = Math.max(0, Math.min(POSTER_BASE.h, drag.y + (point.y - drag.startY)))
    const item = layoutRef.current[drag.key]
    const lines = guideLines(item)

    // lock onto a guide when the element is close enough, and show that line while it holds
    const nearX = lines.vertical.find((value) => Math.abs(value - x) <= SNAP)
    const nearY = lines.horizontal.find((value) => Math.abs(value - y) <= SNAP)
    if (nearX !== undefined) x = nearX
    if (nearY !== undefined) y = nearY

    const next = { ...layoutRef.current, [drag.key]: { ...item, x: Math.round(x), y: Math.round(y) } }
    layoutRef.current = next
    setLayout(next)
    drawGuides(nearX === undefined ? [] : [nearX], nearY === undefined ? [] : [nearY])
  }

  function endDrag() {
    if (!dragRef.current) return
    dragRef.current = null
    clearGuides()
    lastEdit.current = { key: '', at: 0 }
    paint(STILL_WIDTH)
  }

  async function saveLayout() {
    setSaving(true)
    setError(null)
    setSaved(false)
    try {
      await onSave(layoutRef.current)
      savedJson.current = JSON.stringify(layoutRef.current)
      setSaved(true)
    } catch {
      setError('مقدرتش أحفظ الترتيب، جرّب تاني')
    } finally {
      setSaving(false)
    }
  }

  const dirty = JSON.stringify(layout) !== savedJson.current

  const item = layout[selected]
  const sizes = SIZES[selected]
  const nameSelected = selected === 'nameAr' || selected === 'nameEn'
  const nameItem = nameSelected ? layout[selected] : null

  function setSize(size: number) {
    commit({ ...layout, [selected]: { ...layout[selected], size } }, `size-${selected}`)
  }

  function toggleShown() {
    commit({ ...layout, [selected]: { ...layout[selected], show: !layout[selected].show } })
  }

  function toggleArc() {
    if (!nameSelected) return
    commit({ ...layout, [selected]: { ...layout[selected], arc: !layout[selected].arc } })
  }

  function setCurvature(curvature: number) {
    if (!nameSelected) return
    commit({ ...layout, [selected]: { ...layout[selected], curvature } }, `curve-${selected}`)
  }

  /** Puts the English name where the Arabic one was, arc and all, and the other way round. */
  function swapNames() {
    // whichever name lands on the lower slot is lifted clear of the frame's top border, since
    // the Arabic letters drop below their baseline and would otherwise sit on the green line
    const lower = (entry: PosterLayout['nameAr']) => (entry.arc ? entry : { ...entry, y: Math.min(entry.y, 444) })
    commit({
      ...layout,
      nameAr: lower({ ...layout.nameEn }),
      nameEn: lower({ ...layout.nameAr }),
    })
  }

  async function exportPdf() {
    setExporting(true)
    setError(null)
    try {
      await downloadPosterPdf(layoutRef.current, input)
      setDone(true)
      window.setTimeout(() => setDone(false), 3000)
    } catch {
      setError('تعذر تجهيز الـ PDF، جرّب تاني')
    } finally {
      setExporting(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-[#f7f4ec]">
      <div className="flex items-center justify-between gap-2 border-b border-[#e5ded1] bg-white px-3 py-2.5">
        <div>
          <p className="font-display text-sm font-bold text-[#20352a]">بوستر الـ QR</p>
          <p className="text-[10px] text-[#8a9187]">دوس على أي حاجة في البوستر وحرّكها بصبعك</p>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={undo}
            disabled={!past.length}
            aria-label="تراجع"
            className="rounded-full border border-[#e5ded1] p-2 text-[#2f805e] disabled:opacity-30"
          >
            <Undo2 className="h-4 w-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={redo}
            disabled={!future.length}
            aria-label="إعادة"
            className="rounded-full border border-[#e5ded1] p-2 text-[#2f805e] disabled:opacity-30"
          >
            <Redo2 className="h-4 w-4" aria-hidden="true" />
          </button>
          <button type="button" onClick={onClose} className="rounded-full border border-[#e5ded1] p-2 text-[#687268]">
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto px-3 py-3">
        <div className="mx-auto w-full max-w-[430px]">
          <div className="relative">
            <canvas
              ref={canvasRef}
              onPointerDown={onPointerDown}
              onPointerMove={onPointerMove}
              onPointerUp={endDrag}
              onPointerCancel={endDrag}
              className="block w-full touch-none select-none rounded-2xl border border-[#e5ded1] bg-white shadow-sm"
            />
            <canvas
              ref={guideRef}
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 h-full w-full rounded-2xl"
            />
          </div>

          <div className="mt-3 flex flex-wrap gap-1.5">
            {ELEMENTS.map((element) => (
              <button
                key={element.key}
                type="button"
                onClick={() => setSelected(element.key)}
                className={`rounded-full px-3 py-1.5 text-[11px] font-bold ${
                  selected === element.key ? 'bg-[#2f805e] text-white' : 'border border-[#e5ded1] bg-white text-[#687268]'
                }`}
              >
                {element.label}
              </button>
            ))}
            <button
              type="button"
              onClick={swapNames}
              className="inline-flex items-center gap-1 rounded-full border border-[#cfe0d6] bg-[#f1f7f3] px-3 py-1.5 text-[11px] font-bold text-[#2f805e]"
            >
              <ArrowUpDown className="h-3 w-3" aria-hidden="true" />
              بدّل الاسمين
            </button>
          </div>

          <div className="mt-3 rounded-2xl border border-[#e5ded1] bg-white px-3 py-2.5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold text-[#687268]">الحجم</span>
              <span className="text-[11px] font-bold text-[#20352a]">{Math.round(item.size)}</span>
            </div>
            <input
              type="range"
              dir="ltr"
              min={sizes.min}
              max={sizes.max}
              value={item.size}
              onChange={(event) => setSize(Number(event.target.value))}
              className="mt-1 w-full accent-[#2f805e]"
            />

            {nameItem && (
              <div className="mt-2 border-t border-[#f0ebe1] pt-2">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold text-[#687268]">نصف دائري</span>
                  <button
                    type="button"
                    onClick={toggleArc}
                    className={`rounded-full px-3 py-1 text-[11px] font-bold ${
                      nameItem.arc ? 'bg-[#2f805e] text-white' : 'border border-[#e5ded1] text-[#687268]'
                    }`}
                  >
                    {nameItem.arc ? 'مفعّل' : 'مقفول'}
                  </button>
                </div>
                {nameItem.arc && (
                  <>
                    <div className="mt-2 flex items-center justify-between">
                      <span className="text-[11px] font-bold text-[#687268]">درجة الدوران</span>
                      <span className="text-[11px] font-bold text-[#20352a]">{Math.round(nameItem.curvature)}°</span>
                    </div>
                    <input
                      type="range"
                      dir="ltr"
                      min={8}
                      max={85}
                      value={nameItem.curvature}
                      onChange={(event) => setCurvature(Number(event.target.value))}
                      className="mt-1 w-full accent-[#2f805e]"
                    />
                  </>
                )}
              </div>
            )}

            <div className="mt-2 flex items-center justify-between border-t border-[#f0ebe1] pt-2">
              <span className="text-[11px] font-bold text-[#687268]">ظاهر في البوستر</span>
              <button
                type="button"
                onClick={toggleShown}
                className={`rounded-full px-3 py-1 text-[11px] font-bold ${
                  item.show ? 'bg-[#2f805e] text-white' : 'border border-[#e5ded1] text-[#687268]'
                }`}
              >
                {item.show ? 'ظاهر' : 'مخفي'}
              </button>
            </div>
          </div>

          <p className="mt-2 rounded-xl bg-white px-3 py-2 text-[10px] leading-relaxed text-[#8a9187]">
            الخط الوردي بيظهر وانت بتحرك لما العنصر يبقى في نص الصفحة، أو على نفس خط اللوجو، أو تحته بالظبط.
          </p>

          {error && <p className="mt-2 rounded-xl bg-[#fdecec] px-3 py-2 text-[11px] text-[#9b2c2c]">{error}</p>}
        </div>
      </div>

      <div className="border-t border-[#e5ded1] bg-white px-3 py-2.5">
        <div className="mx-auto flex w-full max-w-[430px] items-center gap-2">
          <button
            type="button"
            onClick={() => commit(defaultPosterLayout())}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-[#e5ded1] px-3 text-[11px] font-bold text-[#687268]"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            رجّع الأصلي
          </button>
          <button
            type="button"
            onClick={() => void saveLayout()}
            disabled={saving || (!dirty && saved)}
            className={`inline-flex min-h-11 items-center gap-1.5 rounded-full border px-3 text-[11px] font-bold disabled:opacity-60 ${
              dirty ? 'border-[#2f805e] text-[#2f805e]' : 'border-[#e5ded1] text-[#687268]'
            }`}
          >
            {saved && !dirty ? <Check className="h-3.5 w-3.5" aria-hidden="true" /> : <Save className="h-3.5 w-3.5" aria-hidden="true" />}
            {saving ? 'بيتحفظ...' : saved && !dirty ? 'متحفظ' : 'احفظ الترتيب'}
          </button>
          <button
            type="button"
            onClick={() => void exportPdf()}
            disabled={exporting}
            className="inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-full bg-[#2f805e] px-4 text-xs font-bold text-white disabled:opacity-50"
          >
            {done ? <Check className="h-4 w-4" aria-hidden="true" /> : <Download className="h-4 w-4" aria-hidden="true" />}
            {exporting ? 'بيتجهز...' : done ? 'اتنزل' : 'تنزيل PDF'}
          </button>
        </div>
      </div>
    </div>
  )
}
