/**
 * The platform owner console: one visual language for every page the platform owner
 * opens. The colours come from the platform's own logo (public/platform-logo.webp) -
 * deep forest, lime and orange - and every figure moves the same way, so the platform
 * dashboard and a shop's dashboard read as the same product.
 */
import { useEffect, useRef, useState } from 'react'

/** The logo's lime and orange, and the deep forest the console sits on. */
export const LIME = '#8ee035'
export const ORANGE = '#ff9f1c'
export const INK = '#07170f'

/** Latin digits everywhere in the console: the owner reads them off his shop screens,
 *  and an Arabic zero at hero size renders as a dot. Labels stay Arabic. */
export function money(value: number) {
  return `${Number(value).toLocaleString('en-US', { maximumFractionDigits: 2 })} ج.م`
}

export function count(value: number) {
  return Number(value).toLocaleString('en-US')
}

/** Counts up to the figure once, then follows it. Reduced motion shows it at once. */
export function useCountUp(target: number, duration = 900) {
  const [shown, setShown] = useState(0)
  const from = useRef(0)
  useEffect(() => {
    const quiet = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    if (quiet) { from.current = target; setShown(target); return }
    const start = performance.now()
    const begin = from.current
    let frame = 0
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / duration)
      const eased = 1 - Math.pow(1 - t, 3)
      setShown(begin + (target - begin) * eased)
      if (t < 1) frame = requestAnimationFrame(tick)
      else from.current = target
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [target, duration])
  return shown
}

export function Num({ value, format }: { value: number; format: (n: number) => string }) {
  const shown = useCountUp(Number(value) || 0)
  const decimals = Number.isInteger(Number(value)) ? 0 : 2
  return <span className="tabular-nums">{format(decimals ? Math.round(shown * 100) / 100 : Math.round(shown))}</span>
}

/** The console's motion: one keyframe set and one reduced-motion rule for every page. */
export function ConsoleStyle() {
  return (
    <style>{`
      @keyframes pf-rise{from{opacity:0;transform:translateY(14px)}to{opacity:1;transform:none}}
      @keyframes pf-grow{from{transform:scaleY(0)}to{transform:scaleY(1)}}
      @keyframes pf-fill{from{transform:scaleX(0)}to{transform:scaleX(1)}}
      @keyframes pf-pulse{0%{box-shadow:0 0 0 0 rgba(142,224,53,.55)}100%{box-shadow:0 0 0 9px rgba(142,224,53,0)}}
      @keyframes pf-float{0%,100%{transform:translateY(0) rotate(-2deg)}50%{transform:translateY(-6px) rotate(2deg)}}
      .pf-rise{animation:pf-rise .6s cubic-bezier(.2,.8,.2,1) both}
      .pf-grow{transform-origin:bottom;animation:pf-grow .8s cubic-bezier(.2,.8,.2,1) both}
      .pf-fill{transform-origin:right;animation:pf-fill .9s cubic-bezier(.2,.8,.2,1) both}
      .pf-live{animation:pf-pulse 1.8s ease-out infinite}
      .pf-float{animation:pf-float 6s ease-in-out infinite}
      @media (prefers-reduced-motion:reduce){.pf-rise,.pf-grow,.pf-fill,.pf-live,.pf-float{animation:none}}
      /* A console page takes its form controls with it. Without this an input keeps the
         browser's white box and the console's pale ink on top of it, which is unreadable.
         color-scheme dark also draws the native checkbox, the select arrow and the open
         option list in the dark, so nothing white is left inside a panel. */
      .pf-console{color-scheme:dark}
      .pf-console input:not([type=checkbox]):not([type=radio]):not([type=file]),
      .pf-console select,.pf-console textarea{background-color:rgba(255,255,255,.06);color:#eef6ea;border-color:rgba(255,255,255,.16)}
      .pf-console input::placeholder,.pf-console textarea::placeholder{color:rgba(238,246,234,.38)}
      .pf-console input:disabled,.pf-console select:disabled,.pf-console textarea:disabled{opacity:.65}
      .pf-console select option{background-color:#0b2116;color:#eef6ea}
    `}</style>
  )
}

export const CONSOLE_PAGE = 'relative min-h-screen overflow-hidden bg-[#07170f] px-4 pb-10 pt-5 text-[#eef6ea]'
export const PANEL = 'rounded-[28px] border border-white/10 bg-white/[0.045] p-4 backdrop-blur'

/** The two soft lights behind the content, in the logo's two colours. */
export function ConsoleGlow() {
  return (
    <>
      <div aria-hidden="true" className="pointer-events-none absolute -left-24 -top-24 h-72 w-72 rounded-full bg-[#8ee035]/15 blur-3xl" />
      <div aria-hidden="true" className="pointer-events-none absolute -right-28 top-72 h-72 w-72 rounded-full bg-[#ff9f1c]/10 blur-3xl" />
    </>
  )
}
