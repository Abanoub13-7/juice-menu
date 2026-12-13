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
let saved: {
  y: number
  position: string
  top: string
  left: string
  right: string
  width: string
  overflow: string
  padding: string
  htmlOverscroll: string
} | null = null

export function lockPageScroll(): () => void {
  if (typeof document === 'undefined') return () => {}
  const body = document.body
  const html = document.documentElement
  if (depth === 0) {
    const y = window.scrollY
    saved = {
      y,
      position: body.style.position,
      top: body.style.top,
      left: body.style.left,
      right: body.style.right,
      width: body.style.width,
      overflow: body.style.overflow,
      padding: body.style.paddingRight,
      htmlOverscroll: html.style.overscrollBehavior,
    }
    // The page is pinned where it stands rather than merely told not to scroll: hiding
    // the overflow alone drops the scroll position on some browsers, which would put the
    // person back at the top of the page when the overlay closes. Pinning keeps the
    // pixels still and the position intact, and the position is restored on release.
    const gap = window.innerWidth - html.clientWidth
    if (gap > 0) body.style.paddingRight = `${gap}px`
    body.style.position = 'fixed'
    body.style.top = `-${y}px`
    body.style.left = '0'
    body.style.right = '0'
    body.style.width = '100%'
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
    body.style.position = s.position
    body.style.top = s.top
    body.style.left = s.left
    body.style.right = s.right
    body.style.width = s.width
    body.style.overflow = s.overflow
    body.style.paddingRight = s.padding
    html.style.overscrollBehavior = s.htmlOverscroll
    // Whatever happened while it was locked, the page is exactly where it was. The
    // second pass is not belt-and-braces for its own sake: a tap on the scrim finishes
    // after this runs, and the browser puts a body it has just unfixed back at the top
    // when it does. One frame later nothing else is going to move it.
    window.scrollTo(0, s.y)
    requestAnimationFrame(() => {
      if (Math.abs(window.scrollY - s.y) > 1) window.scrollTo(0, s.y)
    })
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
