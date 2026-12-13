import { useEffect, useRef, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import {
  Bell,
  Bike,
  ChevronLeft,
  ClipboardList,
  History,
  LayoutDashboard,
  QrCode,
  Settings2,
  ShieldCheck,
  Users,
  Wallet,
  X,
} from 'lucide-react'
import StaffNav from '../components/StaffNav'
import { CONSOLE_PAGE, ConsoleGlow, ConsoleStyle, HeaderBadge, PageHeader, count } from '../components/console'
import { getBaristaSession } from '../lib/baristaAuth'
import OfflineBanner from '../components/OfflineBanner'
import { loadAdminSnapshot, useAdminCopy } from '../lib/adminCache'
import { amIPlatformAdmin, shopAccess, shopOwnerEmail as readShopOwnerEmail, staffList, type ShopRole } from '../lib/staff'
import { useShop, useShopPath } from '../context/ShopContext'
import { isSupabaseConfigured } from '../lib/supabase'
import { getDeliveryOrderInfo } from '../lib/delivery'
import { listOrders, listOrderArchive } from '../lib/orders'
import { listOpenTables } from '../lib/tables'
import { useOnlineRefresh } from '../hooks/useOnlineRefresh'
import { daysInArabic, useRenewal } from '../lib/renewal'
import InstallApp from '../components/InstallApp'

/**
 * /s/<slug>/admin/dashboard: the door to the console's own section.
 *
 * Two kinds of thing, kept apart on purpose:
 *  - the day's work, which is what this page is for: the overview, the online queue, the
 *    whole order log, the tables and delivery, in the order a shift uses them;
 *  - the shop's own settings, which are not daily work and do not belong between the
 *    orders: staff, the subscription, the notifications and the owner's account. They sit
 *    behind one door on the side, with the days left on the subscription shown on the door
 *    itself so moving the subscription does not hide the countdown.
 *
 * The menu settings are not here at all: they have their own tab in the header. The alert
 * sound is the speaker in that header, and nothing else.
 */

type HubRow = {
  key: string
  path: string
  label: string
  note: string
  icon: typeof LayoutDashboard
  badge?: { text: string; tone: 'lime' | 'orange' | 'quiet' }
}

/** What the hub saves: the four counts and the access it opened under. */
type HubCopy = { counts: { online?: number; all?: number; tables?: number; staff?: number }; role: ShopRole | null; canManage: boolean }

export default function ConsoleHubPage() {
  const location = useLocation()
  const navigate = useNavigate()
  const p = useShopPath()
  const shop = useShop()
  const [role, setRole] = useState<ShopRole | null>(null)
  const [admin, setAdmin] = useState(false)
  const [checking, setChecking] = useState(true)
  const [allowed, setAllowed] = useState(false)
  const [counts, setCounts] = useState<{ online?: number; all?: number; tables?: number; staff?: number }>({})
  const [userId, setUserId] = useState<string | null>(null)
  // Who is signed in, so the settings door can name the account it opens on.
  const [me, setMe] = useState<string | null>(null)
  // The shop's own account, which is not always the one looking at this screen: the
  // platform owner can open any shop, and the door used to name him as the shop owner.
  const [shopOwnerEmail, setShopOwnerEmail] = useState<string | null>(null)
  const [settingsOpen, setSettingsOpen] = useState(false)
  // The days left on the plan, on the settings door: moving the subscription off this list
  // must not put the countdown out of sight.
  const renewal = useRenewal()
  // The counts this phone last read, so the hub opens on them with no connection.
  const copy = useAdminCopy<HubCopy>('hub', shop.id, userId)
  // The hub is the first screen the owner opens, so it is the one that most needs to read
  // again the moment the connection comes back: the read it already does, asked for once
  // more, with the same not-live line clearing and the same «رجع النت» line as the rest.
  const refreshRef = useRef<() => void>(() => {})

  useEffect(() => {
    let cancelled = false
    async function evaluate() {
      if (!isSupabaseConfigured) return setChecking(false)
      const session = await getBaristaSession()
      if (!session) {
        if (!cancelled) { setChecking(false); setAllowed(false); navigate('/login', { replace: true, state: { from: location.pathname } }) }
        return
      }
      setUserId(session.user.id)
      setMe(session.user.email ?? null)
      // The copy this phone already has answers first: it is the same answer the two reads
      // below would give, and with no connection it is the only one there is. The hub used
      // to sit on «جارِ التحقق من الدخول...» while those reads waited for an answer that
      // was never coming.
      const savedCopy = loadAdminSnapshot<HubCopy>('hub', shop.id, session.user.id)
      if (savedCopy?.data) {
        setRole(savedCopy.data.role ?? null)
        setAllowed(Boolean(savedCopy.data.canManage))
      }
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        setChecking(false)
        return
      }
      // No read on this path may hold the screen for good: whatever has not answered in
      // five seconds is answered by the copy above.
      const [access, platformAdmin] = await Promise.race([
        Promise.all([shopAccess(shop.id).catch(() => null), amIPlatformAdmin().catch(() => false)]),
        new Promise<[null, false]>((resolve) => { window.setTimeout(() => resolve([null, false]), 5000) }),
      ])
      if (cancelled) return
      // The shop's own account, asked for on its own: the staff list needs membership and
      // the platform board needs the second step, while this one answer is readable by
      // the shop's owner/admin and by the platform owner alike.
      void readShopOwnerEmail(shop.id).then((email) => { if (email) setShopOwnerEmail(email) }).catch(() => undefined)
      const saved = access?.canManage ? null : savedCopy
      setRole(access?.role ?? saved?.data.role ?? null)
      setAdmin(platformAdmin)
      setAllowed(Boolean(access?.canManage) || platformAdmin || Boolean(saved?.data.canManage))
      setChecking(false)
    }
    void evaluate()
    return () => { cancelled = true }
  }, [shop.id])

  // The counts are the reason to open a row, so each one is fetched on its own and a
  // failure just leaves that row without a number instead of emptying the page.
  useEffect(() => {
    if (!allowed) return
    let cancelled = false
    async function load() {
      // The numbers this phone read last time, before anything is asked. With no
      // connection the four reads below cannot answer, and the hub waited on them for
      // good: the rows had no figures and the screen never said it was not live.
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        const saved = copy.restore()
        if (saved) setCounts(saved.counts)
        return
      }
      const deadline = window.setTimeout(() => {
        if (cancelled) return
        const saved = copy.restore()
        if (saved) setCounts(saved.counts)
      }, 6000)
      const [online, all, tables, staff] = await Promise.allSettled([
        listOrders().then(async (orders) => {
          const info = orders.length ? await getDeliveryOrderInfo(orders.map((order) => order.id)) : {}
          return orders.filter((order) => order.status === 'new' && (info[order.id]?.channel ?? order.channel) === 'delivery').length
        }),
        listOrderArchive({}, 0, 1).then((result) => result.total),
        listOpenTables().then((rows) => rows.length),
        staffList(shop.id).then((rows) => {
          const owner = rows.find((member) => member.role === 'owner')
          if (owner?.email) setShopOwnerEmail(owner.email)
          return rows.length
        }),
      ])
      window.clearTimeout(deadline)
      if (cancelled) return
      const next = {
        online: online.status === 'fulfilled' ? online.value : undefined,
        all: all.status === 'fulfilled' ? all.value : undefined,
        tables: tables.status === 'fulfilled' ? tables.value : undefined,
        staff: staff.status === 'fulfilled' ? staff.value : undefined,
      }
      setCounts(next)
      // With no connection every count fails at once: the hub opens on the last
      // numbers this phone read instead of a row of blanks.
      if (next.online === undefined && next.all === undefined && next.tables === undefined && next.staff === undefined) {
        const saved = copy.restore()
        if (saved) setCounts(saved.counts)
      } else {
        copy.save({ counts: next, role, canManage: true })
      }
    }
    refreshRef.current = () => { void load() }
    void load()
    return () => {
      cancelled = true
      refreshRef.current = () => {}
    }
  }, [allowed, copy.restore, copy.save, role, shop.id])

  useOnlineRefresh(() => refreshRef.current())

  if (!isSupabaseConfigured) {
    return <Centered>لوحة التحكم غير متاحة — لم يتم ربط قاعدة البيانات بعد</Centered>
  }
  if (checking) return <Centered>جارِ التحقق من الدخول...</Centered>
  if (!allowed) return <Centered>الشاشة دي لصاحب المحل أو المدير.</Centered>

  const rows: HubRow[] = [
    {
      key: 'overview',
      path: 'admin/overview',
      label: 'نظرة عامة',
      note: 'أرقام النهارده وآخر ٧ أيام في شاشة واحدة.',
      icon: LayoutDashboard,
    },
    {
      key: 'online',
      path: 'admin/orders',
      label: 'طلبات أونلاين',
      note: 'الطلبات اللي جاية من بره المحل ومستنية تأكيدك قبل المطبخ.',
      icon: ClipboardList,
      badge: counts.online ? { text: `${count(counts.online)} بانتظار`, tone: 'orange' } : undefined,
    },
    {
      key: 'all',
      path: 'admin/all-orders',
      label: 'كل الطلبات',
      note: 'سجل المحل كله: فلتر بالتاريخ والحالة والقناة، وبحث بالكود أو الموبايل.',
      icon: History,
      badge: counts.all !== undefined ? { text: `${count(counts.all)} طلب`, tone: 'quiet' } : undefined,
    },
    {
      key: 'tables',
      path: 'admin/tables',
      label: 'الطاولات',
      note: 'أكواد الطاولات، والطلبات اللي على كل طاولة دلوقتي.',
      icon: QrCode,
      badge: counts.tables ? { text: `${count(counts.tables)} مفتوحة`, tone: 'lime' } : undefined,
    },
    {
      key: 'delivery',
      path: 'admin/delivery',
      label: 'التوصيل',
      note: 'مواعيد التوصيل، المناطق وأجرتها، والحد الأدنى للطلب.',
      icon: Bike,
    },
  ]

  // The shop's own settings, in the one door on the side. Each row is the page that
  // already exists, so every deep link still lands where it did.
  const settingsRows: { key: string; path: string; label: string; note: string; icon: typeof LayoutDashboard; badge?: string }[] = [
    {
      key: 'staff',
      path: 'admin/staff',
      label: 'الموظفين',
      note: 'مين شغّال في المحل وبأي صلاحية، وإضافة حد جديد.',
      icon: Users,
      badge: counts.staff !== undefined ? `${count(counts.staff)} حساب` : undefined,
    },
    {
      key: 'subscription',
      path: 'admin/subscription',
      label: 'الاشتراك',
      note: 'الباقة اللي المحل عليها، والباقات المتاحة، والرقم اللي بتحوّل عليه.',
      icon: Wallet,
    },
    {
      key: 'notifications',
      path: 'admin/notifications',
      label: 'الإشعارات',
      note: 'كل اللي وصلك من الموقع، وكل تنبيه اتبعت للتليفون.',
      icon: Bell,
    },
    {
      key: 'account',
      path: '/account/security',
      label: 'حساب صاحب المحل',
      note: me ? me : 'كلمة المرور والأمان، والجهاز اللي داخل بيه.',
      icon: ShieldCheck,
    },
  ]

  return (
    <div dir="rtl" className={`${CONSOLE_PAGE} pf-console`}>
      <ConsoleStyle />
      <ConsoleGlow />
      <StaffNav admin={admin} role={role} shell />
      <div className="relative z-10 mx-auto w-full max-w-3xl lg:max-w-5xl xl:max-w-6xl pt-4">
        {/* Offered only when the browser says the app can be installed, and once. */}
        <InstallApp variant="console" />
        {copy.offline && (
          <OfflineBanner
            offline
            savedAt={copy.savedAt}
            pending={0}
            failed={[]}
            syncing={false}
            keptLabel="أرقام"
            onSync={() => { void Promise.resolve() }}
            onDropFailed={() => undefined}
          />
        )}
        <PageHeader
          icon={<LayoutDashboard className="h-4 w-4" aria-hidden="true" />}
          title="لوحة التحكم"
          subtitle={`كل أقسام ${shop.name_ar} في مكان واحد. اختار القسم اللي محتاجه.`}
          countdown={false}
        />

        {/* Two columns from the tablet up: the day's work, and the shop's own settings
            on the side of it. On a phone the door sits above the list, one row, so it
            never eats the width the sections need. The days left ride on the door. */}
        <div className="md:grid md:grid-cols-[minmax(0,1fr)_280px] md:items-start md:gap-3 lg:grid-cols-3">
        <div className="order-1 md:order-2 lg:order-1">
        <button
          type="button"
          onClick={() => setSettingsOpen(true)}
          className="mb-2 flex min-h-[76px] w-full items-center gap-3 rounded-2xl border border-white/10 bg-white/[0.045] px-4 py-3 text-start transition hover:bg-white/[0.075] focus-visible:outline focus-visible:outline-2 focus-visible:outline-c-live"
        >
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-white/[0.06] text-[#8ee035]">
            <Settings2 className="h-[18px] w-[18px]" aria-hidden="true" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <span className="text-[15px] font-extrabold leading-6 text-c-on-night">إعدادات المحل</span>
              {renewal.days !== null && (
                <HeaderBadge tone={renewal.state === 'expired' ? 'orange' : renewal.state === 'warning' || renewal.state === 'today' ? 'orange' : 'quiet'}>
                  {renewal.state === 'expired' ? 'انتهى الاشتراك' : `متبقي ${daysInArabic(renewal.days)}`}
                </HeaderBadge>
              )}
            </span>
            <span className="mt-0.5 block text-[13px] leading-5 text-c-faint">
              {admin && role !== 'owner'
                // The platform owner is a guest inside someone else's shop: the door says
                // so, and names the account the shop actually belongs to.
                ? `داخل كمدير المنصة${me ? ` · ${me}` : ''}${shopOwnerEmail ? ` · صاحب المحل ${shopOwnerEmail}` : ''}`
                : `الموظفين والاشتراك والإشعارات وحساب صاحب المحل${shopOwnerEmail || me ? ` · ${shopOwnerEmail || me}` : ''}`}
            </span>
          </span>
          <ChevronLeft className="h-4 w-4 shrink-0 text-c-faint" aria-hidden="true" />
        </button>
        </div>

        {/* Wide screens get all five doors in one grid: the settings door used to sit alone
            in a narrow column with a hole under it while the other four filled the rest,
            which is what an owner sees when he opens the console on a laptop. At lg this
            wrapper dissolves into the grid above, so the five fill rows evenly and keep
            the order they have always had. */}
        <div className="order-2 mt-2 grid gap-2 md:order-1 md:mt-0 lg:order-2 lg:contents">
          {rows.map((row) => {
            const Icon = row.icon
            return (
              <Link
                key={row.key}
                to={p(row.path)}
                className="flex min-h-[76px] items-center gap-3 rounded-2xl border border-white/10 bg-white/[0.045] px-4 py-3 transition hover:bg-white/[0.075] focus-visible:outline focus-visible:outline-2 focus-visible:outline-c-live"
              >
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-white/[0.06] text-[#8ee035]">
                  <Icon className="h-[18px] w-[18px]" aria-hidden="true" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="text-[15px] font-extrabold leading-6 text-c-on-night">{row.label}</span>
                    {row.badge && <HeaderBadge tone={row.badge.tone}>{row.badge.text}</HeaderBadge>}
                  </span>
                  <span className="mt-0.5 block text-[13px] leading-5 text-c-faint">{row.note}</span>
                </span>
                <ChevronLeft className="h-4 w-4 shrink-0 text-c-faint" aria-hidden="true" />
              </Link>
            )
          })}
        </div>

        </div>

        {settingsOpen && (
          <SettingsSheet
            rows={settingsRows.map((row) => ({ ...row, to: row.path.startsWith('/') ? row.path : p(row.path) }))}
            me={me}
            onClose={() => setSettingsOpen(false)}
          />
        )}
      </div>
    </div>
  )
}

/**
 * The shop's own settings, in one surface that comes in from the side of the screen.
 *
 * Every row is a page that already exists - staff, subscription, notifications, the owner's
 * account - so a deep link to any of them still lands where it did, and the console keeps
 * one place to find them instead of five rows between the orders.
 */
function SettingsSheet({ rows, me, onClose }: {
  rows: { key: string; to: string; label: string; note: string; icon: typeof LayoutDashboard; badge?: string }[]
  me: string | null
  onClose: () => void
}) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  return (
    <div className="fixed inset-0 z-[120]" dir="rtl" role="dialog" aria-modal="true" aria-label="إعدادات المحل">
      <button type="button" aria-label="اقفل الإعدادات" onClick={onClose} className="absolute inset-0 bg-black/55 backdrop-blur-[2px]" />
      <div className="settings-sheet-enter absolute inset-y-0 start-0 flex w-[87%] max-w-sm flex-col border-e border-white/10 bg-[#07170f] shadow-2xl shadow-black/50">
        <div className="flex items-center justify-between gap-2 border-b border-white/10 px-4 py-3">
          <div className="min-w-0">
            <p className="text-[11px] font-bold tracking-wide text-c-live">إعدادات المحل</p>
            <p className="mt-0.5 truncate text-[13px] font-bold text-c-on-night">{me ?? 'حساب صاحب المحل'}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="اقفل"
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-white/15 text-c-on-night transition hover:bg-white/[0.07]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="flex-1 space-y-2 overflow-y-auto p-3">
          {rows.map((row) => {
            const Icon = row.icon
            return (
              <Link
                key={row.key}
                to={row.to}
                onClick={onClose}
                className="flex min-h-[62px] items-center gap-3 rounded-2xl border border-white/10 bg-white/[0.045] px-3 py-2.5 transition hover:bg-white/[0.075] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#8ee035]"
              >
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-white/[0.06] text-[#8ee035]">
                  <Icon className="h-4 w-4" aria-hidden="true" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="text-[15px] font-extrabold text-c-on-night">{row.label}</span>
                    {row.badge && <HeaderBadge tone="quiet">{row.badge}</HeaderBadge>}
                  </span>
                  <span className="mt-0.5 block text-[13px] leading-5 text-c-faint">{row.note}</span>
                </span>
                <ChevronLeft className="h-4 w-4 shrink-0 text-c-faint" aria-hidden="true" />
              </Link>
            )
          })}
        </div>

        <p className="border-t border-white/10 px-4 py-3 text-[11px] leading-5 text-[#7f9a89]">
          إعدادات المنيو ليها تبويبها في الشريط فوق، وصوت التنبيه من أيقونة السماعة هناك.
        </p>
      </div>
      <style>{`@keyframes settings-sheet-enter{from{opacity:0;transform:translate3d(-18px,0,0)}to{opacity:1;transform:none}} .settings-sheet-enter{animation:settings-sheet-enter 220ms cubic-bezier(.22,1,.36,1) both} @media (prefers-reduced-motion: reduce){.settings-sheet-enter{animation:none}}`}</style>
    </div>
  )
}

function Centered({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-screen items-center justify-center bg-[#07170f] px-6 text-center text-sm font-bold text-white/60">
      {children}
    </div>
  )
}
