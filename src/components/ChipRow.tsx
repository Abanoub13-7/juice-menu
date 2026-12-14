import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { ChevronLeft } from 'lucide-react'

type Props = {
  /** Names the row for a screen reader. */
  label: string
  /** The key of the chosen chip. When it changes the row brings that chip to the middle. */
  activeKey: string
  /** Names the button that walks the row along when there is more of it than screen. */
  moreLabel: string
  children: ReactNode
}

/**
 * Moves the row so that `amount` more pixels of it come into view, with `chip` as the thing
 * being measured. Positive moves the content along the row (leftwards in Arabic), which is
 * where the rest of the chips are.
 *
 * Which way `scrollLeft` has to go for that is the browser's own business, and a right-to-
 * left row answers it the other way round. One step of one pixel, put straight back, tells us
 * instead of guessing.
 */
function shift(node: HTMLElement, chip: HTMLElement, amount: number, smooth: boolean) {
  const start = node.scrollLeft
  const before = chip.getBoundingClientRect().left
  let factor = 0
  for (const step of [1, -1]) {
    node.scrollLeft = start + step
    if (node.scrollLeft !== start) {
      factor = chip.getBoundingClientRect().left < before - 0.5 ? step : -step
      node.scrollLeft = start
      break
    }
  }
  if (factor === 0) return
  node.scrollTo({ left: start + factor * amount, behavior: smooth ? 'smooth' : 'auto' })
}

/**
 * A row of filter chips.
 *
 * On a phone it is one line that scrolls sideways instead of a stack of wrapped lines that
 * pushes the products off the first screen. When he taps a chip the row slides that chip to
 * the middle, so the next ones are already in view. Only the row moves, never the page.
 *
 * On a wider screen there is room to wrap, so it wraps: nothing is hidden behind a scroll
 * there.
 *
 * The chosen chip carries `data-chip-active="true"`.
 */
export default function ChipRow({ label, activeKey, moreLabel, children }: Props) {
  const box = useRef<HTMLDivElement>(null)
  const mounted = useRef(false)
  const [edges, setEdges] = useState({ left: false, right: false })
  const [rtl, setRtl] = useState(true)

  // How much of the row is out of sight on each side. Measured from the chips themselves
  // rather than from scrollLeft, so it is right in a right-to-left row too.
  const measure = useCallback(() => {
    const node = box.current
    if (!node) return
    const chips = [...node.children] as HTMLElement[]
    if (chips.length === 0) return
    const bounds = node.getBoundingClientRect()
    const rects = chips.map((chip) => chip.getBoundingClientRect())
    const left = Math.min(...rects.map((rect) => rect.left))
    const right = Math.max(...rects.map((rect) => rect.right))
    setEdges({ left: left < bounds.left - 1, right: right > bounds.right + 1 })
    setRtl(getComputedStyle(node).direction === 'rtl')
  }, [])

  // The chosen chip goes to the middle of the row.
  useEffect(() => {
    const node = box.current
    if (!node) return
    const chip = node.querySelector<HTMLElement>('[data-chip-active="true"]')
    if (chip) {
      const bounds = node.getBoundingClientRect()
      const chipBounds = chip.getBoundingClientRect()
      const offCentre = chipBounds.left + chipBounds.width / 2 - (bounds.left + bounds.width / 2)
      shift(node, chip, offCentre, mounted.current && !window.matchMedia('(prefers-reduced-motion: reduce)').matches)
    }
    mounted.current = true
  }, [activeKey])

  useEffect(() => {
    const node = box.current
    if (!node) return
    measure()
    node.addEventListener('scroll', measure, { passive: true })
    const observer = new ResizeObserver(measure)
    observer.observe(node)
    return () => {
      node.removeEventListener('scroll', measure)
      observer.disconnect()
    }
  }, [measure, children])

  // A soft edge wherever there is more row than screen, so a row that goes on does not look
  // like a row that ended. Short: a long fade swallows the chip being cut and the peek with
  // it.
  const wide = 44
  const soft = 14
  const left = edges.left ? (rtl ? wide : soft) : 0
  const right = edges.right ? (rtl ? soft : wide) : 0
  const mask =
    left && right
      ? `linear-gradient(to right, transparent 0, black ${left}px, black calc(100% - ${right}px), transparent 100%)`
      : left
        ? `linear-gradient(to right, transparent 0, black ${left}px)`
        : right
          ? `linear-gradient(to right, black calc(100% - ${right}px), transparent 100%)`
          : undefined

  // Where the rest of the chips are, in the row's own direction.
  const more = rtl ? edges.left : edges.right

  return (
    <div className="relative">
      <div
        ref={box}
        role="group"
        aria-label={label}
        className="-mx-1 flex gap-2 overflow-x-auto overscroll-x-contain px-1 pb-1 [scrollbar-width:none] sm:flex-wrap sm:overflow-x-visible [&::-webkit-scrollbar]:hidden"
        style={mask ? { maskImage: mask, WebkitMaskImage: mask } : undefined}
      >
        {children}
      </div>
      {more && (
        <button
          type="button"
          aria-label={moreLabel}
          onClick={() => {
            const node = box.current
            const chip = node?.children[0] as HTMLElement | undefined
            if (node && chip) shift(node, chip, Math.round(node.clientWidth * 0.7), true)
          }}
          className={`absolute end-0 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full border border-white/20 bg-white/10 text-white/80 shadow-md backdrop-blur-sm ${rtl ? '' : 'rotate-180'}`}
        >
          <ChevronLeft className="h-4 w-4" aria-hidden="true" />
        </button>
      )}
    </div>
  )
}
