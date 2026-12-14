import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { AlertTriangle, Bell, Bike, CreditCard, Eye, LayoutDashboard, LayoutGrid, LogOut, Menu, Monitor, ReceiptText, Settings2, Store, Users, X } from 'lucide-react'
import ThemeToggle from './ThemeToggle'
import ConsoleBell from './ConsoleBell'
import DeviceAlertsButton from './DeviceAlertsButton'
import { signOutBarista } from '../lib/baristaAuth'
import { amIPlatformAdmin, useShopMembership } from '../lib/staff'
import { useShopLogo, useShopPath, useShopIfReady, useShopSubscription, useStoreConfig } from '../context/ShopContext'
import { addDays, cairoToday, dayMonth, duePhase, shopBilling, type ShopBilling } from '../lib/platform'
import { daysInArabic, useRenewal } from '../lib/renewal'
import type { ShopRole } from '../lib/staff'
import { useOverlayLock } from '../lib/overlayLock'

type Props = {
  admin?: boolean
  role?: ShopRole | null
  /** The shop console's shell: a drawer on a phone, a rail from sm up. The barista board
   *  wears the same shell and the same head band; its own lane tabs stay its navigation. */
  shell?: boolean
}

/**
 * The staff header, shared by every page of one shop: the board, the menu settings
 * and the staff list. Add a section by adding one entry to the list below.
 */
export default function StaffNav({ admin, role, shell = false }: Props) {
  // This nav is only rendered on a shop's board, so it is the marker the console theme
  // reads: a shop surface keeps its primary actions neutral, the platform keeps its lime.
  useEffect(() => {
    document.documentElement.dataset.surface = 'shop'
    return () => { delete document.documentElement.dataset.surface }
  }, [])

  const storeConfig = useStoreConfig()
  const subscription = useShopSubscription()
  const suspended = subscription?.subscription_status === 'suspended'
  const expired = subscription?.subscription_status === 'expired'
  const shop = useShopIfReady()
  const shopId = shop?.id
  // The shell is the shop's chrome: its name, its mark, its bell, the drawer that lists its
  // sections. None of that belongs to a login that is not a member of this shop, so the
  // shell draws nothing at all until the phone knows this login is one. A member keeps the
  // header from the copy on the phone with no round trip.
  const member = useShopMembership(shopId)
  const [billing, setBilling] = useState<ShopBilling | null>(null)
  const logo = useShopLogo()
  const [logoBroken, setLogoBroken] = useState(false)
  const [noticeRead, setNoticeRead] = useState(false)
  const noticeKey = billing?.due_on ? `sub-notice-${shopId}-${billing.due_on}` : ''

  // The notice comes back on every open until it is dismissed for this browser tab.
  useEffect(() => {
    setNoticeRead(noticeKey ? window.sessionStorage.getItem(noticeKey) === '1' : false)
  }, [noticeKey])

  function dismissNotice() {
    if (noticeKey) window.sessionStorage.setItem(noticeKey, '1')
    setNoticeRead(true)
  }

  // The billing date is staff-only, so it is read here rather than on the customer page.
  useEffect(() => {
    if (!shopId) return
    let cancelled = false
    void shopBilling(shopId)
      .then((value) => {
        if (!cancelled) setBilling(value)
      })
      .catch(() => undefined)
    return () => { cancelled = true }
  }, [shopId])

  // A plan that runs out no longer closes the shop by itself: the owner is warned, and the
  // platform owner is the one who decides to switch it off.
  const warning = (() => {
    if (suspended) return null
    if (expired) return 'الاشتراك منتهي. المحل شغال عادي، وجدّد الباقة عشان تفضل مرتاح.'
    if (!billing?.due_on) return null
    const today = cairoToday()
    const phase = duePhase(billing.due_on, billing.grace_days, today)
    if (phase === 'none' || phase === 'upcoming') return null
    const lastOpen = addDays(billing.due_on, billing.grace_days)
    if (phase === 'due-today') {
      return `الاشتراك مستحق النهارده ولسه ما اتسجلش دفع. آخر يوم للاشتراك ${dayMonth(lastOpen)}.`
    }
    if (phase === 'grace') {
      return today === lastOpen
        ? `آخر يوم في فترة السماح للاشتراك (${dayMonth(lastOpen)}).`
        : `الاشتراك في فترة السماح لحد ${dayMonth(lastOpen)}.`
    }
    return 'الاشتراك مستحق ولسه ما اتسجلش دفع.'
  })()
  const warningTitle = expired ? 'اشتراك المحل منتهي' : 'اشتراك المحل مستحق'
  const p = useShopPath()
  const navigate = useNavigate()
  const location = useLocation()
  const [platformAdmin, setPlatformAdmin] = useState(false)
  // A platform admin opens every shop as if it were its manager; a shop login sees
  // the manager sections only with the role it holds inside that shop.
  const manager = role === 'owner' || role === 'admin' || Boolean(admin && !role) || platformAdmin

  useEffect(() => {
    let cancelled = false
    void amIPlatformAdmin()
      .catch(() => false)
      .then((isAdmin) => {
        if (!cancelled) setPlatformAdmin(isAdmin)
      })
    return () => { cancelled = true }
  }, [])

  // Three tabs and no more, so the header fits a phone: the board, the console's own
  // section, and the menu settings. Everything else is a page inside «لوحة التحكم», and
  // that tab lights up for every page of the section.
  const sections: { to: string; label: string; icon?: typeof ReceiptText; show: boolean; also?: string[] }[] = [
    { to: p('barista'), label: 'الطلبات', icon: ReceiptText, show: true },
    {
      to: p('admin/dashboard'),
      label: 'لوحة التحكم',
      icon: LayoutDashboard,
      show: manager,
      also: ['admin/overview', 'admin/day', 'admin/orders', 'admin/all-orders', 'admin/tables', 'admin/delivery', 'admin/staff', 'admin/subscription'].map((path) => p(path)),
    },
    { to: p('admin/menu'), label: 'إعدادات المنيو', icon: Settings2, show: manager, also: [p('admin/prices')] },
  ]

  // The row scrolls on a phone, so the open page has to bring its own tab into
  // view; otherwise a section far along the row would look unselected.
  const navRef = useRef<HTMLElement | null>(null)
  const activeRef = useRef<HTMLAnchorElement | null>(null)
  const [edges, setEdges] = useState({ start: false, end: false })

  const updateEdges = useCallback(() => {
    const nav = navRef.current
    if (!nav) return
    const room = nav.scrollWidth - nav.clientWidth
    const pos = Math.abs(nav.scrollLeft)
    setEdges({ start: pos > 2, end: pos < room - 2 })
  }, [])

  useEffect(() => {
    const nav = navRef.current
    const active = activeRef.current
    if (!nav) return
    if (active) {
      const navBox = nav.getBoundingClientRect()
      const tabBox = active.getBoundingClientRect()
      const delta = tabBox.left + tabBox.width / 2 - (navBox.left + navBox.width / 2)
      if (Math.abs(delta) > 2) nav.scrollLeft += delta
    }
    updateEdges()
  }, [location.pathname, updateEdges])

  useEffect(() => {
    window.addEventListener('resize', updateEdges)
    return () => window.removeEventListener('resize', updateEdges)
  }, [updateEdges])

  // The console shell: a drawer on a phone, a rail from sm up, and one list of sections
  // shared by both. The four controls that used to sit in the header live at its bottom.
  const [drawerOpen, setDrawerOpen] = useState(false)
  /** Where the page stood when the drawer opened, so closing it can put it back there. */
  const openScrollRef = useRef(0)
  // While the drawer is open the page behind it is held still: it does not scroll, it
  // does not take a drag, and the drawer's own list is the only thing that moves. The
  // lock is counted and released on close, whichever way it was closed.
  useOverlayLock(drawerOpen)
  // Closing must not move the page. A button that is focused when it unmounts hands the
  // focus back to the body, and the browser scrolls the body into view - which is the top
  // of the page. The focus is dropped before the drawer goes, and the scrim never takes it.
  const closeDrawer = useCallback(() => {
    // The position the page was at when the drawer opened: by the time a tap on the scrim
    // reaches this handler the browser has already moved the page, so reading it here
    // would only read back the wrong place.
    const y = openScrollRef.current
    const active = document.activeElement as HTMLElement | null
    if (active && typeof active.blur === 'function') active.blur()
    setDrawerOpen(false)
    // A tap on the scrim is still being processed when this runs, and the browser finishes
    // it by bringing its own idea of the page position forward. The page is put back where
    // it was on the next frame, and once more a beat later in case the tap lands after it.
    const put = () => { if (Math.abs(window.scrollY - y) > 1) window.scrollTo(0, y) }
    requestAnimationFrame(put)
    for (const delay of [60, 150, 300, 500]) window.setTimeout(put, delay)
  }, [])
  // A folded rail keeps its names: the label floats beside the icon it belongs to. It is
  // fixed, not absolute, because the rail's own list scrolls and would clip it.
  const [railTip, setRailTip] = useState<{ label: string; top: number } | null>(null)
  const renewal = useRenewal()
  const [railCollapsed, setRailCollapsed] = useState(() => {
    try { return window.localStorage.getItem('jm-console-rail') === 'collapsed' } catch { return false }
  })
  useEffect(() => {
    if (!shell) return
    const root = document.documentElement
    root.dataset.consoleShell = railCollapsed ? 'collapsed' : '1'
    try { window.localStorage.setItem('jm-console-rail', railCollapsed ? 'collapsed' : 'open') } catch { /* storage is optional */ }
    return () => { delete root.dataset.consoleShell }
  }, [shell, railCollapsed])
  // Escape closes the drawer; the scrim is the other way out.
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

  if (member !== true) return null

  if (shell) {
    const items: { to: string; label: string; icon: typeof ReceiptText; also?: string[]; show?: boolean; badge?: string | null; external?: boolean; hint?: string }[] = [
      { to: p('admin/overview'), label: 'نظرة عامة', icon: LayoutDashboard },
      { to: p('admin/all-orders'), label: 'الطلبات', icon: ReceiptText, also: ['admin/orders', 'admin/day', 'admin/all-orders'].map((x) => p(x)) },
      // The live board the barista works from, right under the admin view of the same
      // orders: one is the work, the other is the record.
      { to: p('barista'), label: 'لوحة الباريستا', icon: Monitor },
      { to: p('admin/tables'), label: 'الطاولات', icon: LayoutGrid },
      { to: p('admin/delivery'), label: 'التوصيل', icon: Bike },
      { to: p('admin/staff'), label: 'الموظفين', icon: Users, show: manager },
      { to: p('admin/notifications'), label: 'الإشعارات', icon: Bell },
      { to: p('admin/subscription'), label: 'الاشتراك', icon: CreditCard, badge: renewal.days === null ? null : renewal.state === 'expired' ? 'انتهى' : renewal.state === 'today' ? 'ينتهي اليوم' : `متبقي ${daysInArabic(renewal.days)}` },
      { to: p('admin/menu'), label: 'إعدادات المنيو', icon: Settings2, also: [p('admin/prices')] },
      // What the customer actually gets, next to the page that edits it. It is not a section
      // of the console, so it opens in its own tab and leaves the console where it was.
      { to: p(''), label: 'منيو العميل', icon: Eye, external: true, hint: 'المنيو زي ما العميل بيشوفه — يفتح في تاب جديد' },
    ].filter((item) => {
      if (item.show === false) return false
      // A barista gets the board and nothing else: new orders reach it with sound, and the
      // shop's notifications screen refuses the role, so offering it was a dead end.
      if (role === 'barista' && !manager) return item.label === 'لوحة الباريستا'
      return true
    })

    const isActive = (item: { to: string; also?: string[] }) =>
      location.pathname === item.to || location.pathname.startsWith(`${item.to}/`) || (item.also ?? []).some((x) => location.pathname === x || location.pathname.startsWith(`${x}/`))

    const list = (rail: boolean) => (
      <nav aria-label="أقسام لوحة التحكم" className="flex flex-1 flex-col gap-0.5 overflow-y-auto overscroll-contain p-2">
        {/* The way back out of a shop, for the platform owner only. It is not a section of
            this shop, so it sits above a divider and reads as leaving rather than as one
            more page. */}
        {platformAdmin && role !== 'barista' && (
          <>
            <Link
              to="/platform"
              aria-label="إدارة المنصة"
              title="إدارة المنصة"
              className={`mb-1 flex min-h-11 items-center gap-2.5 rounded-xl border border-white/10 px-3 text-[13.5px] font-extrabold text-[#eef6ea] transition hover:bg-white/[0.06] ${rail ? 'justify-center px-0' : ''}`}
            >
              <LayoutDashboard className="h-[18px] w-[18px] shrink-0" aria-hidden="true" />
              {!rail && <span className="truncate">إدارة المنصة</span>}
            </Link>
            <span className="mb-1 block h-px bg-white/10" aria-hidden="true" />
          </>
        )}
        {items.map((item) => {
          const Icon = item.icon
          // An outward link is never the page you are on: its address is the shop's root,
          // which every console address starts with.
          const active = !item.external && isActive(item)
          const rowClass = `flex min-h-11 items-center gap-2.5 rounded-xl px-3 text-[13.5px] font-bold transition ${
            active ? 'border border-white/60 bg-white/20 text-white' : 'text-[#9fb8a8] hover:bg-white/[0.06] hover:text-[#eef6ea]'
          } ${rail ? 'group relative justify-center px-0' : ''}`
          if (item.external) {
            return (
              <a
                key={item.to}
                href={item.to}
                target="_blank"
                rel="noreferrer"
                aria-label={item.hint ?? item.label}
                title={item.hint ?? item.label}
                onMouseEnter={(e) => { if (rail) { const b = e.currentTarget.getBoundingClientRect(); setRailTip({ label: item.label, top: b.top + b.height / 2 }) } }}
                onMouseLeave={() => setRailTip(null)}
                onFocus={(e) => { if (rail) { const b = e.currentTarget.getBoundingClientRect(); setRailTip({ label: item.label, top: b.top + b.height / 2 }) } }}
                onBlur={() => setRailTip(null)}
                className={rowClass}
              >
                <Icon className="h-[18px] w-[18px] shrink-0" aria-hidden="true" />
                {!rail && <span className="truncate">{item.label}</span>}
                {!rail && <span className="ms-auto shrink-0 text-[11px] text-[#9fb8a8]" aria-hidden="true">↗</span>}
              </a>
            )
          }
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
              className={rowClass}
            >
              <Icon className="h-[18px] w-[18px] shrink-0" aria-hidden="true" />
              {!rail && <span className="truncate">{item.label}</span>}
              {!rail && item.badge && (
                /* One tone in both themes and in both states. The active row's own ink on a
                   tint of itself was invisible on the dark theme, and a countdown is not the
                   thing to hide on the page he opened to read it. */
                <span className="ms-auto shrink-0 rounded-full bg-[#ff9f1c]/15 px-2 py-0.5 text-[11px] font-bold text-[#ffcf8a]">{item.badge}</span>
              )}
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
        <div className={`mt-0.5 flex items-center gap-2 rounded-xl px-2 py-1 ${rail ? 'flex-col' : 'justify-between'}`}>
          {!rail && <span className="text-[13px] font-bold text-[#eef6ea]">الصوت</span>}
          <DeviceAlertsButton asSwitch={!rail} className={rail ? 'h-11 w-11' : ''} />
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
        <header className="sticky top-0 z-40 border-b border-white/10 bg-[#07170f]">
          <div className="mx-auto flex max-w-6xl items-center gap-2 px-3 py-2 sm:px-6">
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
            <Link
              to={p('admin/overview')}
              title="نظرة عامة"
              className="flex min-h-11 min-w-0 items-center gap-2 rounded-xl focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#8ee035]"
            >
              <span className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-white/15 bg-white/[0.06] text-[#8ee035]">
                {logoBroken
                  ? <Store className="h-4 w-4" aria-hidden="true" />
                  : <img src={logo} alt="" className="h-full w-full object-contain p-0.5" onError={() => setLogoBroken(true)} />}
              </span>
              <span className="min-w-0">
                <span className="block font-display text-[13.5px] font-bold leading-tight text-[#eef6ea] sm:truncate sm:text-[16px]">{storeConfig.nameAr}</span>
                {storeConfig.nameEn && storeConfig.nameEn !== storeConfig.nameAr && (
                  <span dir="ltr" className="hidden truncate text-[10.5px] font-normal leading-tight text-[#7f9a88] sm:block">{storeConfig.nameEn}</span>
                )}
              </span>
            </Link>
            <div className="ms-auto flex shrink-0 items-center gap-1.5">
              {platformAdmin && (
                <Link to="/platform" aria-label="لوحة المنصة" title="لوحة المنصة" className="hidden h-11 items-center gap-1.5 rounded-full border border-white/15 px-3 text-[12px] font-bold text-[#cfe3d3] sm:flex">
                  <LayoutDashboard className="h-3.5 w-3.5" aria-hidden="true" /> المنصة
                </Link>
              )}
              <Link to={p('')} aria-label="منيو المحل للزوار" title="منيو المحل للزوار" className="hidden h-11 items-center gap-1.5 rounded-full border border-white/15 px-3 text-[12px] font-bold text-[#cfe3d3] sm:flex">
                <ReceiptText className="h-3.5 w-3.5" aria-hidden="true" /> المنيو
              </Link>
              <Link
                to={p('barista')}
                aria-label="لوحة الباريستا"
                title="لوحة الباريستا"
                className="flex h-11 w-11 items-center justify-center rounded-full border border-white/15 text-[#cfe3d3] transition hover:bg-white/[0.06]"
              >
                <Monitor className="h-[18px] w-[18px]" aria-hidden="true" />
              </Link>
              <span className="[&>a]:h-11 [&>a]:w-11"><ConsoleBell /></span>
            </div>
          </div>
          {warning && noticeRead && (
            <div dir="rtl" className="border-t border-[#ff9f1c]/30 bg-[#ff9f1c]/10 px-3 py-2 text-center text-[12px] font-bold leading-relaxed text-[#ffd7a1]">
              {warning}
              {manager && <Link to={p('admin/subscription')} className="mr-1 text-[#8ee035] underline">تجديد الاشتراك</Link>}
            </div>
          )}
          {suspended && (
            <div dir="rtl" className="border-t border-[#ff6b6b]/30 bg-[#ff6b6b]/10 px-3 py-2 text-center text-[12px] font-bold leading-relaxed text-[#ffb4b4]">
              اشتراك المحل موقوف مؤقتًا: الطلبات الجديدة متوقفة، والمنيو مش ظاهر للعملاء. كل بياناتك ومكانها زي ما هي.
            </div>
          )}
        </header>

        {/* From sm up: the rail is simply there. */}
        {railCollapsed && railTip && (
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

        {/* On a phone: the same list in a drawer, opened from the start of the header. */}
        {drawerOpen && (
          <div className="fixed inset-0 z-[60] sm:hidden" role="dialog" aria-modal="true" aria-label="قائمة أقسام المحل">
            <button type="button" aria-label="اقفل القائمة" onClick={closeDrawer} onMouseDown={(e) => e.preventDefault()} className="absolute inset-0 touch-none bg-black/55 backdrop-blur-[2px]" />
            <div className="absolute inset-y-0 start-0 flex w-[84%] max-w-xs flex-col overflow-y-auto overscroll-contain border-e border-white/10 bg-[#07170f] shadow-2xl">
              <div className="flex items-center justify-between gap-2 border-b border-white/10 px-3 py-2">
                <span className="truncate ps-1 text-[13px] font-bold text-[#eef6ea]">{storeConfig.nameAr}</span>
                <button type="button" onClick={closeDrawer} aria-label="اقفل القائمة" className="flex h-11 w-11 items-center justify-center rounded-full border border-white/15 text-[#cfe3d3]">
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
              {list(false)}
              {bottom(false)}
            </div>
          </div>
        )}
      </>
    )
  }

  return (
    <header className="border-b border-white/10 bg-[#07170f]">
      {/* Row one is who you are, and the two things that are not navigation. */}
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-2 px-3 pt-3 sm:px-6 sm:pt-4">
        <Link
          to={p('barista')}
          title="الطلبات — الصفحة الرئيسية للمحل"
          className="flex min-w-0 items-center gap-2 rounded-xl focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#8ee035]"
        >
          <span className="flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-white/15 bg-white/[0.06] text-[#8ee035] sm:h-9 sm:w-9">
            {logoBroken
              ? <Store className="h-4 w-4" aria-hidden="true" />
              : <img src={logo} alt="" className="h-full w-full object-contain p-0.5" onError={() => setLogoBroken(true)} />}
          </span>
          <span className="min-w-0">
            {/* On a narrow phone the name wraps rather than ends in an ellipsis: the
                shop's own name is the one thing in the header that must read whole. */}
            <span className="block font-display text-[13.5px] font-bold leading-tight text-[#eef6ea] sm:truncate sm:text-[17px]">{storeConfig.nameAr}</span>
            {storeConfig.nameEn && storeConfig.nameEn !== storeConfig.nameAr && (
              <span dir="ltr" className="hidden truncate text-[10.5px] font-normal leading-tight text-[#7f9a88] sm:block">{storeConfig.nameEn}</span>
            )}
          </span>
        </Link>
        <div className="flex shrink-0 items-center gap-1.5">
          {platformAdmin && (
            <Link
              to="/platform"
              aria-label="لوحة المنصة"
              title="لوحة المنصة"
              className="flex h-9 items-center gap-1.5 rounded-full border border-white/15 px-2 text-[11px] font-bold text-[#cfe3d3] sm:h-9 sm:px-2.5 sm:text-[11.5px]"
            >
              <LayoutDashboard className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">المنصة</span>
            </Link>
          )}
          <Link
            to={p('')}
            aria-label="منيو المحل للزوار"
            title="منيو المحل للزوار"
            className="flex h-9 items-center gap-1.5 rounded-full border border-white/15 px-2 text-[11px] font-bold text-[#cfe3d3] sm:h-9 sm:px-2.5 sm:text-[11.5px]"
          >
            <ReceiptText className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">المنيو</span>
          </Link>
          <DeviceAlertsButton className="h-8 w-8 sm:h-9 sm:w-9" />
          <ThemeToggle className="h-8 w-8 sm:h-9 sm:w-9" />
          <button
            type="button"
            onClick={() => {
              // The local session is already gone when this returns, so the way out is
              // immediate; the server hears about it in the background.
              void signOutBarista().then(() => navigate('/login', { replace: true }))
            }}
            aria-label="تسجيل الخروج"
            title="تسجيل الخروج"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-white/15 text-[#cfe3d3] sm:h-9 sm:w-9"
          >
            <LogOut className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Row two is one line of sections, the same gap between each, scrolling
          sideways on a narrow phone instead of wrapping into uneven rows. A fade on
          the side that still has tabs tells the finger there is more to scroll. */}
      <div className="relative">
        <nav
          ref={navRef}
          onScroll={updateEdges}
          aria-label="تنقل الموظفين"
          className="mx-auto flex max-w-6xl items-center gap-1 overflow-x-auto px-2 pb-2.5 pt-2.5 sm:gap-1.5 sm:px-6 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          {sections.filter((section) => section.show).map((section) => {
            const Icon = section.icon
            const active = location.pathname === section.to
              || location.pathname.startsWith(`${section.to}/`)
              || (section.also ?? []).some((extra) => location.pathname === extra || location.pathname.startsWith(`${extra}/`))
            return (
              <Link
                key={section.to}
                to={section.to}
                ref={active ? activeRef : undefined}
                aria-current={active ? 'page' : undefined}
                className={`inline-flex min-h-10 shrink-0 items-center justify-center gap-1 whitespace-nowrap rounded-xl px-2 text-[12.5px] font-bold transition sm:gap-1.5 sm:px-3 ${
                  active ? 'border border-white/60 bg-white/20 text-white' : 'text-[#9fb8a8] hover:bg-white/[0.06]'
                }`}
              >
                {Icon && <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />} {section.label}
              </Link>
            )
          })}
        </nav>
        <span
          aria-hidden="true"
          className={`pointer-events-none absolute inset-y-0 right-0 w-6 bg-gradient-to-l from-[#07170f] to-transparent transition-opacity ${edges.start ? 'opacity-100' : 'opacity-0'}`}
        />
        <span
          aria-hidden="true"
          className={`pointer-events-none absolute inset-y-0 left-0 w-6 bg-gradient-to-r from-[#07170f] to-transparent transition-opacity ${edges.end ? 'opacity-100' : 'opacity-0'}`}
        />
      </div>
      {warning && !noticeRead && (
        <div dir="rtl" className="border-t-2 border-[#ff9f1c]/50 bg-[#ff9f1c]/10">
          <div className="mx-auto flex max-w-6xl flex-col gap-2.5 px-3 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-6">
            <div className="flex items-start gap-2.5">
              <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#ff9f1c] text-[#07170f]">
                <AlertTriangle className="h-4 w-4" aria-hidden="true" />
              </span>
              <div>
                <p className="text-[13px] font-bold text-[#ffd7a1]">{warningTitle}</p>
                <p className="mt-0.5 text-[12px] font-bold leading-relaxed text-[#ffd7a1]">{warning}</p>
                {manager && (
                  <Link to={p('admin/subscription')} className="mt-1 inline-block text-[12px] font-extrabold text-[#8ee035] underline">
                    تجديد الاشتراك
                  </Link>
                )}
              </div>
            </div>
            <button
              type="button"
              onClick={dismissNotice}
              className="min-h-9 shrink-0 rounded-full bg-[#ff9f1c] px-4 text-[12px] font-bold text-[#07170f]"
            >
              فهمت، كمّل
            </button>
          </div>
        </div>
      )}
      {warning && noticeRead && (
        <div dir="rtl" className="border-t border-[#ff9f1c]/30 bg-[#ff9f1c]/10 px-3 py-2 text-center text-[12px] font-bold leading-relaxed text-[#ffd7a1]">
          {warning}
          {manager && (
            <Link to={p('admin/subscription')} className="mr-1 text-[#8ee035] underline">تجديد الاشتراك</Link>
          )}
        </div>
      )}
      {suspended && (
        <div dir="rtl" className="border-t border-[#ff6b6b]/30 bg-[#ff6b6b]/10 px-3 py-2 text-center text-[12px] font-bold leading-relaxed text-[#ffb4b4]">
          اشتراك المحل موقوف مؤقتًا: الطلبات الجديدة متوقفة، والمنيو مش ظاهر للعملاء. كل بياناتك ومكانها زي ما هي.
        </div>
      )}
    </header>
  )
}
