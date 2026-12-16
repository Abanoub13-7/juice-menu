import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import {
  ArrowRight,
  CalendarClock,
  CreditCard,
  LayoutDashboard,
  LogOut,
  Menu,
  RefreshCw,
  Store,
  UserRound,
  X,
} from 'lucide-react'
import { signOutBarista } from '../lib/baristaAuth'
import ThemeToggle from './ThemeToggle'
import { useOverlayLock } from '../lib/overlayLock'

/**
 * The platform console's own shell: the same drawer on a phone, the same rail on a wide
 * screen, the same tokens and controls as the shop console, so the platform is not a
 * second language for the same product.
 *
 * Every destination here is one the platform owner can actually use. The setup and safety
 * screens are not in this list yet - they still live inside the overview - and nothing is
 * listed that would open on a refusal.
 */
/**
 * Where "back" lands when there is no history to go back through - a page opened from a
 * link outside the app, a fresh tab, a reload of a page that was itself the first one.
 * Each platform screen names the one screen that holds it.
 */
function parentOf(pathname: string): string {
  if (/^\/platform\/shop\/[^/]+/.test(pathname)) return '/platform/shops'
  if (pathname === '/platform') return '/shops'
  if (pathname.startsWith('/platform/')) return '/platform'
  return '/platform'
}

/** One step back, in the app, never onto another site and never into nothing. */
function useGoBack() {
  const navigate = useNavigate()
  const location = useLocation()
  return useCallback(() => {
    const state = window.history.state as { idx?: number } | null
    const idx = typeof state?.idx === 'number' ? state.idx : 0
    if (idx > 0) {
      navigate(-1)
      return
    }
    navigate(parentOf(location.pathname), { replace: true })
  }, [location.pathname, navigate])
}

export default function PlatformNav({ onRefresh }: { onRefresh?: () => void }) {
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [railCollapsed, setRailCollapsed] = useState(() => {
    try { return window.localStorage.getItem('jm-platform-rail') === 'collapsed' } catch { return false }
  })
  const [railTip, setRailTip] = useState<{ label: string; top: number } | null>(null)
  const openScrollRef = useRef(0)
  const location = useLocation()
  const navigate = useNavigate()
  const goBack = useGoBack()

  // The page behind the drawer is held still, exactly as in the shop console.
  useOverlayLock(drawerOpen)

  const closeDrawer = useCallback(() => {
    const y = openScrollRef.current
    const active = document.activeElement as HTMLElement | null
    if (active && typeof active.blur === 'function') active.blur()
    setDrawerOpen(false)
    const put = () => { if (Math.abs(window.scrollY - y) > 1) window.scrollTo(0, y) }
    requestAnimationFrame(put)
    for (const delay of [60, 150, 300, 500]) window.setTimeout(put, delay)
  }, [])

  // The rail pushes the page instead of covering it, the same way the shop console does.
  useEffect(() => {
    const root = document.documentElement
    root.dataset.consoleShell = railCollapsed ? 'collapsed' : '1'
    try { window.localStorage.setItem('jm-platform-rail', railCollapsed ? 'collapsed' : 'open') } catch { /* storage is optional */ }
    return () => { delete root.dataset.consoleShell }
  }, [railCollapsed])

  useEffect(() => {
    if (!drawerOpen) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') closeDrawer() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [drawerOpen, closeDrawer])
  useEffect(() => {
    if (drawerOpen) openScrollRef.current = window.scrollY
  }, [drawerOpen])
  useEffect(() => { setDrawerOpen(false) }, [location.pathname])

  const items = [
    { to: '/platform', label: 'نظرة عامة', icon: LayoutDashboard, also: [] as string[] },
    { to: '/platform/shops', label: 'المحلات', icon: Store, also: [] as string[] },
    { to: '/platform/subscriptions', label: 'الاشتراكات', icon: CalendarClock, also: [] as string[] },
    { to: '/platform/billing', label: 'الباقات والدفع', icon: CreditCard, also: [] as string[] },
    { to: '/platform/account', label: 'حسابي', icon: UserRound, also: [] as string[] },
  ]
  // One item is active at a time. The overview is the exact root only: every other screen
  // lives under /platform/, so a prefix match would light the overview on all of them.
  const isActive = (item: { to: string; also: string[] }) => {
    if (item.to === '/platform') return location.pathname === '/platform'
    return location.pathname === item.to
      || location.pathname.startsWith(`${item.to}/`)
      || item.also.some((x) => location.pathname === x || location.pathname.startsWith(`${x}/`))
  }

  const list = (rail: boolean) => (
    <nav aria-label="أقسام لوحة المنصة" className="flex flex-1 flex-col gap-0.5 overflow-y-auto overscroll-contain p-2">
      {items.map((item) => {
        const Icon = item.icon
        const active = isActive(item)
        return (
          <Link
            key={item.to}
            to={item.to}
            aria-current={active ? 'page' : undefined}
            aria-label={item.label}
            title={item.label}
            onMouseEnter={(e) => { if (rail) { const b = e.currentTarget.getBoundingClientRect(); setRailTip({ label: item.label, top: b.top + b.height / 2 }) } }}
            onMouseLeave={() => setRailTip(null)}
            onFocus={(e) => { if (rail) { const b = e.currentTarget.getBoundingClientRect(); setRailTip({ label: item.label, top: b.top + b.height / 2 }) } }}
            onBlur={() => setRailTip(null)}
            className={`flex min-h-11 items-center gap-2.5 rounded-xl px-3 text-[13.5px] font-bold transition ${
              active ? 'bg-[#8ee035] text-[#07170f]' : 'text-[#9fb8a8] hover:bg-white/[0.06] hover:text-[#eef6ea]'
            } ${rail ? 'group relative justify-center px-0' : ''}`}
          >
            <Icon className="h-[18px] w-[18px] shrink-0" aria-hidden="true" />
            {!rail && <span className="truncate">{item.label}</span>}
          </Link>
        )
      })}
    </nav>
  )

  const bottom = (rail: boolean) => (
    <div className="border-t border-white/10 p-2">
      <div className={`flex items-center gap-2 rounded-xl px-2 py-1 ${rail ? 'flex-col' : 'justify-between'}`}>
        {!rail && <span className="text-[13px] font-bold text-[#eef6ea]">الثيم</span>}
        <ThemeToggle asSwitch={!rail} className={rail ? 'h-11 w-11' : ''} />
      </div>
      <button
        type="button"
        onClick={() => { void signOutBarista().then(() => navigate('/login', { replace: true })) }}
        className={`mt-1 flex min-h-11 w-full items-center gap-2.5 rounded-xl px-3 text-[13.5px] font-bold text-[#ffb4b4] transition hover:bg-[#ff6b6b]/10 ${rail ? 'justify-center px-0' : ''}`}
      >
        <LogOut className="h-[18px] w-[18px] shrink-0" aria-hidden="true" />
        {!rail && 'تسجيل الخروج'}
      </button>
    </div>
  )

  return (
    <>
      {railTip && (
        <span
          className="pointer-events-none fixed z-[45] hidden -translate-y-1/2 whitespace-nowrap rounded-lg bg-[#07170f] px-2.5 py-1 text-[12px] font-bold text-[#eef6ea] shadow-lg sm:block"
          style={{ top: railTip.top, insetInlineStart: 80 }}
        >
          {railTip.label}
        </span>
      )}
      <aside className={`fixed inset-y-0 start-0 z-30 hidden flex-col border-e border-white/10 bg-[#07170f] pt-2 transition-[width] duration-200 sm:flex ${railCollapsed ? 'w-[72px]' : 'w-[236px]'}`}>
        {list(railCollapsed)}
        {bottom(railCollapsed)}
      </aside>

      {drawerOpen && (
        <div className="fixed inset-0 z-[60] sm:hidden" role="dialog" aria-modal="true" aria-label="قائمة أقسام لوحة المنصة">
          <button type="button" aria-label="اقفل القائمة" onClick={closeDrawer} onMouseDown={(e) => e.preventDefault()} className="absolute inset-0 touch-none bg-black/55 backdrop-blur-[2px]" />
          <div className="absolute inset-y-0 start-0 flex w-[84%] max-w-xs flex-col overflow-y-auto overscroll-contain border-e border-white/10 bg-[#07170f] shadow-2xl">
            <div className="flex items-center justify-between gap-2 border-b border-white/10 px-3 py-2">
              <span className="truncate ps-1 text-[13px] font-bold text-[#eef6ea]">لوحة المنصة</span>
              <button type="button" onClick={closeDrawer} aria-label="اقفل القائمة" className="flex h-11 w-11 items-center justify-center rounded-full border border-white/15 text-[#cfe3d3]">
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
            {list(false)}
            {bottom(false)}
          </div>
        </div>
      )}

      <header className="sticky top-0 z-40 border-b border-white/10 bg-[#07170f]">
        <div className="mx-auto flex max-w-6xl items-center gap-2 px-3 py-2 sm:px-6">
          <button
            type="button"
            onClick={goBack}
            aria-label="رجوع خطوة"
            title="رجوع خطوة"
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-white/15 text-[#cfe3d3] transition hover:bg-white/[0.06]"
          >
            <ArrowRight className="h-5 w-5" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => setDrawerOpen(true)}
            aria-label="افتح القائمة"
            aria-expanded={drawerOpen}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-white/15 text-[#cfe3d3] transition hover:bg-white/[0.06] sm:hidden"
          >
            <Menu className="h-5 w-5" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => setRailCollapsed((v) => !v)}
            aria-label={railCollapsed ? 'وسّع القائمة' : 'اطوِ القائمة'}
            className="hidden h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-white/15 text-[#cfe3d3] transition hover:bg-white/[0.06] sm:flex"
          >
            <Menu className="h-5 w-5" aria-hidden="true" />
          </button>
          <Link to="/platform" title="نظرة عامة" className="flex min-h-11 min-w-0 items-center gap-2 rounded-xl">
            <img src="/platform-logo.webp" alt="" className="h-9 w-9 shrink-0 object-contain" />
            <span className="min-w-0">
              <span className="block font-display text-[13.5px] font-bold leading-tight text-[#eef6ea] sm:text-[16px]">لوحة المنصة</span>
              <span className="hidden truncate text-[10.5px] font-normal leading-tight text-[#7f9a88] sm:block">إدارة المحلات والاشتراكات</span>
            </span>
          </Link>
          <div className="ms-auto flex shrink-0 items-center gap-1.5">
            {onRefresh && (
              <button
                type="button"
                onClick={onRefresh}
                aria-label="تحديث"
                title="تحديث"
                className="flex h-11 w-11 items-center justify-center rounded-full border border-white/15 bg-white/5 text-[#cfe3d3] active:scale-95"
              >
                <RefreshCw className="h-4 w-4" aria-hidden="true" />
              </button>
            )}
          </div>
        </div>
      </header>
    </>
  )
}
