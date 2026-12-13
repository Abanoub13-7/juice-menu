import { useEffect } from 'react'

/**
 * One rule for every overlay in the app - the drawer, the notification sheet, a dialog,
 * a bottom sheet: while it is open the page underneath does not scroll and does not take
 * a drag, the overlay's own list is the only thing that scrolls, and the lock is released
 * exactly as it was taken - by the X, the scrim, Escape, a route change or an unmount -
 * leaving the page where the person left it.
 *
 * The lock is counted, so two overlays that overlap do not unlock each other: the page
 * comes back only when the last one closes.
 */
let depth = 0
let saved: { overflow: string; padding: string; htmlOverscroll: string } | null = null

/**
 * Stops the page scrolling without moving it. Only the body's overflow is touched: hiding
 * the html element's overflow is what drops the scroll position to the top, and pinning
 * the body with position:fixed loses it on the way back, so neither is used. The scroll
 * offset stays exactly where it is and the page is scrollable again the moment this is
 * released.
 */
export function lockPageScroll(): () => void {
  if (typeof document === 'undefined') return () => {}
  const body = document.body
  const html = document.documentElement
  if (depth === 0) {
    saved = {
      overflow: body.style.overflow,
      padding: body.style.paddingRight,
      htmlOverscroll: html.style.overscrollBehavior,
    }
    // A desktop scrollbar disappearing would shift the whole page sideways under the
    // overlay; the gap it leaves is held open instead.
    const gap = window.innerWidth - html.clientWidth
    if (gap > 0) body.style.paddingRight = `${gap}px`
    body.style.overflow = 'hidden'
    // The end of the page's own scroll must not chain to anything behind it.
    html.style.overscrollBehavior = 'none'
  }
  depth += 1
  let released = false
  return () => {
    if (released) return
    released = true
    depth = Math.max(0, depth - 1)
    if (depth > 0 || !saved) return
    const s = saved
    saved = null
    body.style.overflow = s.overflow
    body.style.paddingRight = s.padding
    html.style.overscrollBehavior = s.htmlOverscroll
  }
}

/**
 * Locks the page while `open` is true, or while the overlay is mounted when `open` is
 * left out - for the dialogs that are only mounted when they are open.
 */
export function useOverlayLock(open = true): void {
  useEffect(() => {
    if (!open) return
    return lockPageScroll()
  }, [open])
}
