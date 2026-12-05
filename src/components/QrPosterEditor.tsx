import { useCallback, useEffect, useRef, useState } from 'react'
import { ArrowUpDown, Check, Download, RotateCcw, X } from 'lucide-react'
import {
  POSTER_BASE,
  defaultPosterLayout,
  downloadPosterPdf,
  drawPosterPreview,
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
 * the finger instead of lagging a frame behind every event.
 */
export default function QrPosterEditor({
  nameAr,
  nameEn,
  slug,
  url,
  qrSvg,
  logoUrl,
  onClose,
}: {
  nameAr: string
  nameEn: string | null
  slug: string
  url: string
  qrSvg: string
  logoUrl: string | null
  onClose: () => void
}) {
  const [layout, setLayout] = useState<PosterLayout>(() => defaultPosterLayout())
  const [selected, setSelected] = useState<ElementKey>('nameAr')
  const [exporting, setExporting] = useState(false)
  const [done, setDone] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const layoutRef = useRef<PosterLayout>(layout)
  const frameRef = useRef<number | null>(null)
  const drawToken = useRef(0)
  const draggingRef = useRef(false)
  const dragRef = useRef<{ key: ElementKey; startX: number; startY: number; x: number; y: number } | null>(null)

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
    paint(STILL_WIDTH)
  }, [layout, paint])

  function commit(next: PosterLayout) {
    layoutRef.current = next
    setLayout(next)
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
      w: Math.min(arName.w, 560),
      h: current.nameAr.size * 1.6,
    })
    if (nameEn) {
      list.push({
        key: 'nameEn',
        x: current.nameEn.x,
        y: current.nameEn.y - current.nameEn.size * 0.7,
        w: Math.min(enName.w, 520),
        h: current.nameEn.size * 1.6,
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
    for (const key of ['nameEn', 'nameAr', 'logo', 'qr'] as ElementKey[]) {
      if (!current[key].show) continue
      const box = boxes().find((item) => item.key === key)
      if (!box) continue
      if (
        point.x >= box.x - box.w / 2 &&
        point.x <= box.x + box.w / 2 &&
        point.y >= box.y - box.h / 2 &&
        point.y <= box.y + box.h / 2
      ) {
        return key
      }
    }
    return null
  }

  function onPointerDown(event: React.PointerEvent<HTMLCanvasElement>) {
    const point = toBase(event)
    const hit = pick(point)
    if (!hit) return
    setSelected(hit)
    const item = layoutRef.current[hit]
    dragRef.current = { key: hit, startX: point.x, startY: point.y, x: item.x, y: item.y }
    draggingRef.current = true
    event.currentTarget.setPointerCapture(event.pointerId)
  }

  function onPointerMove(event: React.PointerEvent<HTMLCanvasElement>) {
    const drag = dragRef.current
    if (!drag) return
    const point = toBase(event)
    const x = Math.round(Math.max(0, Math.min(POSTER_BASE.w, drag.x + (point.x - drag.startX))))
    const y = Math.round(Math.max(0, Math.min(POSTER_BASE.h, drag.y + (point.y - drag.startY))))
    layoutRef.current = { ...layoutRef.current, [drag.key]: { ...layoutRef.current[drag.key], x, y } }
    paint(DRAG_WIDTH)
  }

  function endDrag() {
    if (!dragRef.current) return
    dragRef.current = null
    draggingRef.current = false
    commit({ ...layoutRef.current })
  }

  const item = layout[selected]
  const sizes = SIZES[selected]
  const nameSelected = selected === 'nameAr' || selected === 'nameEn'
  const nameItem = nameSelected ? layout[selected] : null

  function setSize(size: number) {
    commit({ ...layout, [selected]: { ...layout[selected], size } })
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
    commit({ ...layout, [selected]: { ...layout[selected], curvature } })
  }

  /** Puts the English name where the Arabic one was, arc and all, and the other way round. */
  function swapNames() {
    // whichever name lands on the lower slot is lifted clear of the frame's top border, since
    // the Arabic letters drop below their baseline and would otherwise sit on the green line
    const lower = (item: PosterLayout['nameAr']) => (item.arc ? item : { ...item, y: Math.min(item.y, 444) })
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
        <button type="button" onClick={onClose} className="rounded-full border border-[#e5ded1] p-2 text-[#687268]">
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto px-3 py-3">
        <div className="mx-auto w-full max-w-[430px]">
          <canvas
            ref={canvasRef}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={endDrag}
            onPointerCancel={endDrag}
            className="w-full touch-none select-none rounded-2xl border border-[#e5ded1] bg-white shadow-sm"
          />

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
