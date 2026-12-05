import { useCallback, useEffect, useRef, useState } from 'react'
import { Check, Download, RotateCcw, X } from 'lucide-react'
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
  nameAr: { min: 18, max: 140 },
  nameEn: { min: 12, max: 90 },
}

/** A scratch context, only to measure the names for the hit boxes. */
let measureCtx: CanvasRenderingContext2D | null = null
function measure(text: string, size: number) {
  if (!measureCtx) measureCtx = document.createElement('canvas').getContext('2d')
  if (!measureCtx) return { w: text.length * size * 0.5, h: size }
  measureCtx.font = `700 ${size}px "Tajawal", "Reem Kufi", sans-serif`
  return { w: measureCtx.measureText(text).width, h: size }
}

/**
 * The poster editor: the blank design with the shop's logo, name and code laid on it, all of
 * them movable and resizable by hand, with the name either on an arc of a chosen depth or on
 * a straight line. The preview draws through the same renderer the PDF uses.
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
  const dragRef = useRef<{ key: ElementKey; startX: number; startY: number; x: number; y: number } | null>(null)
  const drawToken = useRef(0)

  const input: QrPdfInput = {
    nameAr,
    nameEn: nameEn ?? undefined,
    slug,
    url,
    qrSvg,
    logoUrl,
  }

  // the preview follows the layout; a draw that finishes late never overwrites a newer one
  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const token = ++drawToken.current
    canvas.width = 760
    canvas.height = Math.round((760 * POSTER_BASE.h) / POSTER_BASE.w)
    void drawPosterPreview(canvas, layout, input).catch(() => {
      if (token === drawToken.current) setError('تعذر رسم البوستر، جرّب تحديث الصفحة')
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layout, qrSvg, logoUrl, nameAr, nameEn])

  /** Where each element sits on the artwork, so a finger can pick it. */
  const boxes = useCallback(() => {
    const list: { key: ElementKey; x: number; y: number; w: number; h: number }[] = []
    const arName = measure(nameAr, layout.nameAr.size)
    const enName = measure(nameEn ?? '', layout.nameEn.size)
    list.push({
      key: 'nameAr',
      x: layout.nameAr.x,
      y: layout.nameAr.y - layout.nameAr.size * 0.7,
      w: Math.min(arName.w, 560),
      h: layout.nameAr.size * 1.5,
    })
    if (nameEn) {
      list.push({
        key: 'nameEn',
        x: layout.nameEn.x,
        y: layout.nameEn.y - layout.nameEn.size * 0.8,
        w: Math.min(enName.w, 470),
        h: layout.nameEn.size * 1.5,
      })
    }
    list.push({
      key: 'logo',
      x: layout.logo.x,
      y: layout.logo.y,
      w: layout.logo.size,
      h: layout.logo.size,
    })
    list.push({ key: 'qr', x: layout.qr.x, y: layout.qr.y, w: layout.qr.size, h: layout.qr.size })
    return list
  }, [layout, nameAr, nameEn])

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
    const order: ElementKey[] = ['nameEn', 'nameAr', 'logo', 'qr']
    const all = boxes()
    for (const key of order) {
      const box = all.find((item) => item.key === key)
      if (!box) continue
      const shown = key === 'nameAr' ? layout.nameAr.show : key === 'nameEn' ? layout.nameEn.show : key === 'logo' ? layout.logo.show : layout.qr.show
      if (!shown) continue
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
    const item = layout[hit]
    dragRef.current = { key: hit, startX: point.x, startY: point.y, x: item.x, y: item.y }
    event.currentTarget.setPointerCapture(event.pointerId)
  }

  function onPointerMove(event: React.PointerEvent<HTMLCanvasElement>) {
    const drag = dragRef.current
    if (!drag) return
    const point = toBase(event)
    const x = Math.round(Math.max(0, Math.min(POSTER_BASE.w, drag.x + (point.x - drag.startX))))
    const y = Math.round(Math.max(0, Math.min(POSTER_BASE.h, drag.y + (point.y - drag.startY))))
    setLayout((current) => ({ ...current, [drag.key]: { ...current[drag.key], x, y } }))
  }

  function endDrag() {
    dragRef.current = null
  }

  const item = layout[selected]
  const sizes = SIZES[selected]

  function setSize(size: number) {
    setLayout((current) => ({ ...current, [selected]: { ...current[selected], size } }))
  }

  function toggleShown() {
    setLayout((current) => ({ ...current, [selected]: { ...current[selected], show: !current[selected].show } }))
  }

  async function exportPdf() {
    setExporting(true)
    setError(null)
    try {
      await downloadPosterPdf(layout, input)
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

            {selected === 'nameAr' && (
              <div className="mt-2 border-t border-[#f0ebe1] pt-2">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold text-[#687268]">نصف دائري</span>
                  <button
                    type="button"
                    onClick={() =>
                      setLayout((current) => ({
                        ...current,
                        nameAr: { ...current.nameAr, arc: !current.nameAr.arc },
                      }))
                    }
                    className={`rounded-full px-3 py-1 text-[11px] font-bold ${
                      layout.nameAr.arc ? 'bg-[#2f805e] text-white' : 'border border-[#e5ded1] text-[#687268]'
                    }`}
                  >
                    {layout.nameAr.arc ? 'مفعّل' : 'مقفول'}
                  </button>
                </div>
                {layout.nameAr.arc && (
                  <>
                    <div className="mt-2 flex items-center justify-between">
                      <span className="text-[11px] font-bold text-[#687268]">درجة الدوران</span>
                      <span className="text-[11px] font-bold text-[#20352a]">{Math.round(layout.nameAr.curvature)}°</span>
                    </div>
                    <input
                      type="range"
                      dir="ltr"
                      min={8}
                      max={85}
                      value={layout.nameAr.curvature}
                      onChange={(event) =>
                        setLayout((current) => ({
                          ...current,
                          nameAr: { ...current.nameAr, curvature: Number(event.target.value) },
                        }))
                      }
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
            onClick={() => setLayout(defaultPosterLayout())}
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
