import type { ReactNode } from 'react'
/**
 * The platform owner console: one visual language for every page the platform owner
 * opens. The colours come from the platform's own logo (public/platform-logo.webp) -
 * deep forest, lime and orange - and every figure moves the same way, so the platform
 * dashboard and a shop's dashboard read as the same product.
 */
import { useEffect, useRef, useState } from 'react'
import { useLocation } from 'react-router-dom'
import ConsoleBell from './ConsoleBell'
import { useShopIfReady } from '../context/ShopContext'
import { useShopMembership } from '../lib/staff'
import SubscriptionCountdown from './SubscriptionCountdown'

/** Two surfaces share this frame: a shop's board at /s/<slug>/... and the platform's own
 *  console. The frame follows the surface it is in - the shop's board is neutral apart from
 *  the header band, and the platform keeps the logo's lime. */
function useConsoleSurface(): 'shop' | 'platform' {
  const { pathname } = useLocation()
  return pathname.startsWith('/s/') ? 'shop' : 'platform'
}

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

/** Arabic counts in threes: one and two have their own words, three to ten take the
 *  plural, and from eleven the noun goes back to the singular. "16 طلبات" is the kind
 *  of sentence that makes a screen read as translated instead of written. */
export function counted(value: number, one: string, two: string, few: string, many: string) {
  const n = Math.abs(value)
  const rest = n % 100
  if (n === 1) return one
  if (n === 2) return two
  if (rest >= 3 && rest <= 10) return `${count(n)} ${few}`
  return `${count(n)} ${many}`
}

/** One sentence for an arrival, because the sentence changes shape with the number. */
export function newOrdersPhrase(value: number) {
  if (value === 1) return 'وصل طلب جديد!'
  if (value === 2) return 'وصل طلبين جديدين'
  if (value >= 3 && value <= 10) return `وصلت ${count(value)} طلبات جديدة`
  return `وصل ${count(value)} طلب جديد`
}

export function orderPhrase(value: number) {
  return counted(value, 'طلب واحد', 'طلبين', 'طلبات', 'طلب')
}

export function tablePhrase(value: number) {
  return counted(value, 'طاولة واحدة', 'طاولتين', 'طاولات', 'طاولة')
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
      /* A screen showing a saved copy is not live: nothing that changes a shop can be
         pressed until a read lands. A control that only reads opts back in with .pf-allow. */
      .pf-not-live button:not(.pf-allow),.pf-not-live [role=button]:not(.pf-allow){pointer-events:none;opacity:.5}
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


/**
 * The shop's colour, read as a surface. The header is the one place in the console that
 * wears it, so the text sitting on it has to survive it: a colour close to white or close
 * to black is not a surface this header can paint, and the neutral head is kept instead of
 * printing unreadable words on it.
 */
export function brandSurface(color: string | null | undefined): { tint: string; ink: string; muted: string } | null {
  const hex = (color ?? '').trim()
  const match = /^#?([0-9a-f]{6})$/i.exec(hex)
  if (!match) return null
  const value = parseInt(match[1], 16)
  const channel = (c: number) => {
    const s = c / 255
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
  }
  const luminance = 0.2126 * channel((value >> 16) & 255) + 0.7152 * channel((value >> 8) & 255) + 0.0722 * channel(value & 255)
  // Too light or too dark to carry a band: the neutral header is the safe answer.
  if (luminance > 0.78 || luminance < 0.02) return null
  // The band carries the shop's own colour, so white text on it has to clear 4.5:1 against
  // that colour. White is kept, and the band is darkened only as far as it takes to clear,
  // inside a small cap so the shop still recognises its colour. A colour too light to clear
  // even at the cap keeps its exact tint and takes dark ink instead.
  const rgb = [(value >> 16) & 255, (value >> 8) & 255, value & 255]
  const ratio = (a: number[], b: number[]) => {
    const lum = (c: number[]) => 0.2126 * channel(c[0]) + 0.7152 * channel(c[1]) + 0.0722 * channel(c[2])
    const l1 = lum(a), l2 = lum(b)
    const hi = Math.max(l1, l2), lo = Math.min(l1, l2)
    return (hi + 0.05) / (lo + 0.05)
  }
  const WHITE = [255, 255, 255]
  const DARK = [16, 40, 26]
  const shade = (f: number) => rgb.map((c) => Math.round(c * f))
  const fit = [1, 0.97, 0.94, 0.91, 0.88, 0.85, 0.82].map(shade).find((candidate) => ratio(WHITE, candidate) >= 4.5)
  const tintRgb = fit ?? rgb
  const ink = fit ? WHITE : DARK
  const hexOf = (c: number[]) => '#' + c.map((v) => v.toString(16).padStart(2, '0')).join('')
  const inkHex = hexOf(ink)
  // The muted line keeps as much transparency as it can while still clearing 4.5:1 on the
  // band it actually sits on.
  const blend = (base: number[], alpha: number) => base.map((c, i) => Math.round(c * alpha + tintRgb[i] * (1 - alpha)))
  const muted = [0.9, 0.85, 0.8, 0.75]
    .map((alpha) => ({ alpha, rgb: blend(ink, alpha) }))
    .find((option) => ratio(option.rgb, tintRgb) >= 4.5)
  const mutedCss = muted ? `rgba(${ink.join(',')},${muted.alpha})` : inkHex
  return {
    tint: hexOf(tintRgb),
    ink: inkHex,
    muted: mutedCss,
  }
}

/** What a page's header looks like when it belongs to a shop: its colour, its mark, its name. */
export interface HeaderBrand {
  color?: string | null
  logo?: string | null
  name?: string | null
}

/**
 * The header every console page wears: the title, what it is for, and the one
 * action that belongs to it.
 *
 * The badge rides in the same wrapping line as the title instead of floating
 * beside it, so a long title at 360px pushes it onto the next line rather than
 * under it, and nothing ever collides.
 */
export function PageHeader({
  title,
  subtitle,
  badge,
  action,
  icon,
  bell = false,
  countdown = true,
  brand,
}: {
  title: string
  subtitle?: string
  badge?: ReactNode
  action?: ReactNode
  icon?: ReactNode
  /** The notifications bell. Off by default now that the console shell's header carries
   *  one on every page; a page that wants its own passes bell. Platform pages turn it off: it
   *  belongs to a shop, and a platform page is not inside one. */
  bell?: boolean
  /** The days left on the plan, beside the bell. On the hub it is turned off because the
   *  countdown rides on the settings door there, and two of the same number is noise. */
  countdown?: boolean
  /** A shop page's own header: the shop's colour as the band, its mark, its name. The
   *  platform pages pass nothing and keep the plain head. */
  brand?: HeaderBrand
}) {
  // The shop's colour, its mark and its name belong to the people who work in the shop.
  // A login that is not a member of it gets the plain head: another shop's identity is not
  // something to paint for a visitor to its console address, however briefly.
  const shop = useShopIfReady()
  const member = useShopMembership(shop?.id ?? null)
  const shown = member === true ? brand : undefined
  const surface = brandSurface(shown?.color)
  const frame = useConsoleSurface()
  if (shown && surface) {
    return (
      <div className="pf-brand-head mb-4 overflow-hidden rounded-2xl px-4 py-3" style={{ background: surface.tint, color: surface.ink, ['--pf-brand-ink' as string]: surface.ink, ['--pf-brand-tint' as string]: surface.tint }}>
        <div className="flex items-center gap-2.5">
          {shown.logo
            ? <img src={shown.logo} alt="" className="h-9 w-9 shrink-0 rounded-xl object-contain" />
            : <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-[15px] font-extrabold" style={{ background: surface.muted, color: surface.tint }}>{(shown.name ?? ' ').trim().charAt(0)}</span>}
          <div className="min-w-0 flex-1">
            {shown.name && <p className="truncate text-[12px] font-bold" style={{ color: surface.muted }}>{shown.name}</p>}
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <h1 className="font-display text-[21px] font-bold leading-tight">{title}</h1>
              {badge}
              {bell && (
                <span className="ms-auto flex items-center gap-2">
                  {countdown && <SubscriptionCountdown />}
                  <ConsoleBell />
                </span>
              )}
            </div>
          </div>
        </div>
        {/* A unitless line height, so the lines grow with the text. A fixed 24px leading
            with a bigger system font on the phone made the lines run into each other and
            the last one spill out of the band, under whatever came next. */}
        {subtitle && <p className="mt-1.5 max-w-[46ch] break-words text-[12.5px] leading-[1.6]" style={{ color: surface.muted }}>{subtitle}</p>}
        {action && <div className="mt-3">{action}</div>}
      </div>
    )
  }
  return (
    <div className="mb-4">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
        {icon && <span className="pf-head-icon flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-white/[0.06] text-[#8ee035]" data-surface={frame}>{icon}</span>}
        <h1 className="font-display text-[21px] font-bold leading-tight text-white">{title}</h1>
        {badge}
        {bell && (
          <span className="ms-auto flex items-center gap-2">
            {countdown && <SubscriptionCountdown />}
            <ConsoleBell />
          </span>
        )}
      </div>
      {subtitle && <p className="mt-1.5 max-w-[46ch] break-words text-[13px] leading-[1.6] text-white/50">{subtitle}</p>}
      {action && <div className="mt-3">{action}</div>}
    </div>
  )
}

/**
 * The head of one block of a console page. It used to be copied into each platform page,
 * which is how three copies drifted apart; it lives here now so every block on every
 * console page wears the same head.
 */
export function ConsoleSection({
  icon,
  title,
  meta,
  delay = 0,
  children,
}: {
  icon: ReactNode
  title: string
  meta?: ReactNode
  delay?: number
  children: ReactNode
}) {
  const frame = useConsoleSurface()
  return (
    <section className="pf-rise mb-4" style={{ animationDelay: `${delay}ms` }}>
      {/* The head is bounded to the measure of the group it introduces: on a wide screen a
          heading and its own chip must not end up at opposite edges of the page. */}
      <div className="mb-2 flex max-w-2xl items-center justify-between gap-3 px-1">
        <h2 className="flex min-w-0 items-center gap-2 font-display text-[15px] font-bold text-white">
          <span className="pf-head-icon flex h-7 w-7 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-white/10 text-[#8ee035]" data-surface={frame}>
            {icon}
          </span>
          <span className="truncate">{title}</span>
        </h2>
        {meta && <span className="shrink-0 text-[11px] text-white/45">{meta}</span>}
      </div>
      {children}
    </section>
  )
}

/**
 * What a console page shows when its read failed: one sentence and a retry, and nothing
 * else. Every figure, list, filter and editable field on the page is a claim about data
 * the page does not have, so none of them render.
 */
export function ConsoleFailedRead({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div className="rounded-2xl border border-[#ff6b6b]/30 bg-[#ff6b6b]/10 p-4">
      <p className="text-[13px] font-bold leading-6 text-[#ffb4b4]">{message}</p>
      <button
        type="button"
        onClick={onRetry}
        className="mt-3 inline-flex min-h-10 items-center rounded-full border border-white/20 px-4 text-[12.5px] font-bold text-white/80"
      >
        إعادة المحاولة
      </button>
    </div>
  )
}

/** A small pill for a count or a state that belongs in a page header. */
export function HeaderBadge({ children, tone = 'lime' }: { children: ReactNode; tone?: 'lime' | 'orange' | 'quiet' }) {
  const tones = {
    lime: 'bg-[#8ee035]/15 text-[#b9ef7a] border-[#8ee035]/30',
    orange: 'bg-[#ff9f1c] text-[#07170f] border-transparent',
    quiet: 'bg-white/10 text-white/60 border-transparent',
  }
  return (
    <span className={`inline-flex shrink-0 items-center rounded-full border px-2.5 py-1 text-[11.5px] font-bold ${tones[tone]}`}>
      {children}
    </span>
  )
}
