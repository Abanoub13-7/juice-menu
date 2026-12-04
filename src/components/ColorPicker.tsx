import { useEffect, useRef, useState } from 'react'

interface ColorPickerProps {
  open: boolean
  title: string
  /** the colour the picker opens on, #RRGGBB */
  value: string
  onCancel: () => void
  onConfirm: (hex: string) => void
}

function clamp(value: number, low: number, high: number): number {
  return Math.min(high, Math.max(low, value))
}

/** #RRGGBB -> [hue 0..360, saturation 0..100, lightness 0..100] */
function hexToHsl(hex: string): [number, number, number] {
  const clean = hex.replace('#', '')
  const r = parseInt(clean.slice(0, 2), 16) / 255
  const g = parseInt(clean.slice(2, 4), 16) / 255
  const b = parseInt(clean.slice(4, 6), 16) / 255
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const l = (max + min) / 2
  if (max === min) return [0, 0, l * 100]
  const d = max - min
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min)
  let h: number
  if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) / 6
  else if (max === g) h = ((b - r) / d + 2) / 6
  else h = ((r - g) / d + 4) / 6
  return [h * 360, s * 100, l * 100]
}

function hslToHex(h: number, s: number, l: number): string {
  const hue = (((h % 360) + 360) % 360) / 360
  const sat = clamp(s, 0, 100) / 100
  const light = clamp(l, 0, 100) / 100
  const q = light < 0.5 ? light * (1 + sat) : light + sat - light * sat
  const p = 2 * light - q
  const channel = (t: number) => {
    let value = t
    if (value < 0) value += 1
    if (value > 1) value -= 1
    if (value < 1 / 6) return p + (q - p) * 6 * value
    if (value < 1 / 2) return q
    if (value < 2 / 3) return p + (q - p) * (2 / 3 - value) * 6
    return p
  }
  const toByte = (value: number) => Math.round(clamp(value, 0, 1) * 255).toString(16).padStart(2, '0')
  const r = hue < 1 / 6 ? q + (p - q) * 6 * hue : channel(hue + 1 / 3)
  const g = channel(hue)
  const b = channel(hue - 1 / 3)
  return `#${toByte(r)}${toByte(g)}${toByte(b)}`
}

/**
 * The colour picker the dashboard uses instead of the browser's own popup: a wheel for the
 * hue, and under it the run from white through the chosen colour to black, so he can see
 * how close he is to either end. Touch and mouse both work, and it hands back #RRGGBB.
 */
export default function ColorPicker({ open, title, value, onCancel, onConfirm }: ColorPickerProps) {
  const [hue, setHue] = useState(0)
  const [light, setLight] = useState(50)
  const wheelRef = useRef<HTMLDivElement | null>(null)
  const rampRef = useRef<HTMLDivElement | null>(null)
  const dragging = useRef<'wheel' | 'ramp' | null>(null)

  useEffect(() => {
    if (!open) return
    const [h, , l] = hexToHsl(value)
    setHue(h)
    setLight(l)
  }, [open, value])

  if (!open) return null

  const hex = hslToHex(hue, 100, light)

  function hueFromPoint(clientX: number, clientY: number) {
    const box = wheelRef.current?.getBoundingClientRect()
    if (!box) return
    const dx = clientX - (box.left + box.width / 2)
    const dy = clientY - (box.top + box.height / 2)
    const degrees = (Math.atan2(dy, dx) * 180) / Math.PI
    setHue((degrees + 360) % 360)
  }

  function lightFromPoint(clientX: number) {
    const box = rampRef.current?.getBoundingClientRect()
    if (!box) return
    const ratio = clamp((clientX - box.left) / box.width, 0, 1)
    // left end is white (100%), right end is black (0%)
    setLight(Math.round((1 - ratio) * 100))
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/45 p-3 sm:items-center"
      onClick={onCancel}
      role="presentation"
    >
      <div
        className="w-full max-w-sm rounded-2xl bg-white p-4 shadow-2xl"
        onClick={(event) => event.stopPropagation()}
        role="dialog"
        aria-label={title}
      >
        <div className="mb-3 flex items-center justify-between gap-2">
          <p className="text-sm font-bold text-[#20352a]">{title}</p>
          <span className="flex items-center gap-2">
            <span className="h-6 w-9 rounded-md border border-[#e5ded1]" style={{ backgroundColor: hex }} />
            <span dir="ltr" className="font-mono text-[11px] text-[#687268]">{hex}</span>
          </span>
        </div>

        {/* The wheel: drag anywhere on it and the angle from 3 o'clock, clockwise, is the hue.
            The gradient starts at 90deg for exactly that reason - red sits at 3 o'clock, cyan at
            9 - so the marker and the ring always agree. */}
        <div
          ref={wheelRef}
          className="relative mx-auto touch-none select-none"
          style={{ width: 216, height: 216 }}
          onPointerDown={(event) => {
            dragging.current = 'wheel'
            event.currentTarget.setPointerCapture(event.pointerId)
            hueFromPoint(event.clientX, event.clientY)
          }}
          onPointerMove={(event) => {
            if (dragging.current === 'wheel') hueFromPoint(event.clientX, event.clientY)
          }}
          onPointerUp={() => { dragging.current = null }}
          onPointerCancel={() => { dragging.current = null }}
        >
          <div
            className="absolute inset-0 rounded-full"
            style={{
              background: 'conic-gradient(from 90deg, #ff0000, #ffff00, #00ff00, #00ffff, #0000ff, #ff00ff, #ff0000)',
              WebkitMask: 'radial-gradient(circle, transparent 57%, #000 59%)',
              mask: 'radial-gradient(circle, transparent 57%, #000 59%)',
            }}
          />
          <div
            className="pointer-events-none absolute h-6 w-6 -translate-x-1/2 -translate-y-1/2 rounded-full border-[3px] border-white shadow-md"
            style={{
              left: `${50 + 42 * Math.cos((hue * Math.PI) / 180)}%`,
              top: `${50 + 42 * Math.sin((hue * Math.PI) / 180)}%`,
              backgroundColor: hslToHex(hue, 100, 50),
            }}
          />
        </div>
        <p className="mt-1 text-center text-[10px] text-[#8a9187]">لف على الدايرة واختار اللون</p>

        {/* the run from white, through the chosen colour, to black */}
        <div
          ref={rampRef}
          className="relative mt-3 h-11 touch-none select-none rounded-xl border border-[#e5ded1]"
          style={{ background: `linear-gradient(90deg, #ffffff 0%, ${hslToHex(hue, 100, 50)} 50%, #000000 100%)` }}
          onPointerDown={(event) => {
            dragging.current = 'ramp'
            event.currentTarget.setPointerCapture(event.pointerId)
            lightFromPoint(event.clientX)
          }}
          onPointerMove={(event) => {
            if (dragging.current === 'ramp') lightFromPoint(event.clientX)
          }}
          onPointerUp={() => { dragging.current = null }}
          onPointerCancel={() => { dragging.current = null }}
        >
          <div
            className="pointer-events-none absolute top-1/2 h-8 w-[6px] -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow"
            style={{ left: `${100 - light}%`, backgroundColor: hex }}
          />
        </div>
        {/* dir=ltr so the labels sit under the end of the ramp they describe */}
        <div dir="ltr" className="mt-1 flex justify-between text-[10px] text-[#8a9187]">
          <span>أبيض</span>
          <span>اللون</span>
          <span>أسود</span>
        </div>

        <div className="mt-4 flex items-center gap-2">
          <button
            type="button"
            onClick={() => onConfirm(hex)}
            className="inline-flex min-h-10 flex-1 items-center justify-center rounded-full bg-[#2f805e] px-4 text-[12px] font-bold text-white"
          >
            تعيين
          </button>
          <button
            type="button"
            onClick={onCancel}
            className="min-h-10 rounded-full border border-[#e5ded1] px-4 text-[12px] font-bold text-[#687268]"
          >
            إلغاء
          </button>
        </div>
      </div>
    </div>
  )
}
