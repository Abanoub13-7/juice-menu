import { useEffect, useRef, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import {
  Bike,
  ChevronLeft,
  ClipboardList,
  History,
  LayoutDashboard,
  QrCode,
  Settings2,
  Users,
  Volume2,
  Wallet,
} from 'lucide-react'
import StaffNav from '../components/StaffNav'
import { CONSOLE_PAGE, ConsoleGlow, ConsoleStyle, HeaderBadge, PageHeader, count } from '../components/console'
import { getBaristaSession } from '../lib/baristaAuth'
import OfflineBanner from '../components/OfflineBanner'
import { loadAdminSnapshot, useAdminCopy } from '../lib/adminCache'
import { amIPlatformAdmin, shopAccess, staffList, type ShopRole } from '../lib/staff'
import { useShop, useShopPath } from '../context/ShopContext'
import { isSupabaseConfigured } from '../lib/supabase'
import { getDeliveryOrderInfo } from '../lib/delivery'
import { listOrders, listOrderArchive } from '../lib/orders'
import { listOpenTables } from '../lib/tables'
import { useOnlineRefresh } from '../hooks/useOnlineRefresh'
import { previewAlertChime } from '../lib/alertSound'
import InstallApp from '../components/InstallApp'

/**
 * /s/<slug>/admin/dashboard: the door to the console's own section.
 *
 * The top bar carries three things only - the board, this section, and the menu
 * settings - so the shop's phone header stops overflowing. Everything else lives
 * here, one row each: what the page is for, and the one number that page is opened
 * for. It is a page rather than a dropdown, so it behaves the same on a phone.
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
      const access = await shopAccess(shop.id).catch(() => null)
      const platformAdmin = await amIPlatformAdmin().catch(() => false)
      if (cancelled) return
      const saved = access?.canManage ? null : loadAdminSnapshot<HubCopy>('hub', shop.id, session.user.id)
      setUserId(session.user.id)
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
      const [online, all, tables, staff] = await Promise.allSettled([
        listOrders().then(async (orders) => {
          const info = orders.length ? await getDeliveryOrderInfo(orders.map((order) => order.id)) : {}
          return orders.filter((order) => order.status === 'new' && (info[order.id]?.channel ?? order.channel) === 'delivery').length
        }),
        listOrderArchive({}, 0, 1).then((result) => result.total),
        listOpenTables().then((rows) => rows.length),
        staffList(shop.id).then((rows) => rows.length),
      ])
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
    {
      key: 'staff',
      path: 'admin/staff',
      label: 'الموظفين',
      note: 'مين شغّال في المحل وبأي صلاحية، وإضافة حد جديد.',
      icon: Users,
      badge: counts.staff !== undefined ? { text: `${count(counts.staff)} حساب`, tone: 'quiet' } : undefined,
    },
    {
      key: 'subscription',
      path: 'admin/subscription',
      label: 'الاشتراك',
      note: 'الباقة اللي المحل عليها، والباقات المتاحة، والرقم اللي بتحوّل عليه.',
      icon: Wallet,
    },
  ]

  return (
    <div dir="rtl" className={`${CONSOLE_PAGE} pf-console`}>
      <ConsoleStyle />
      <ConsoleGlow />
      <StaffNav admin={admin} role={role} />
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
        />

        <div className="grid gap-2 lg:grid-cols-2">
          {rows.map((row) => {
            const Icon = row.icon
            return (
              <Link
                key={row.key}
                to={p(row.path)}
                className="flex min-h-[68px] items-center gap-3 rounded-2xl border border-white/10 bg-white/[0.045] px-3.5 py-3 transition hover:bg-white/[0.075] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#8ee035]"
              >
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-white/[0.06] text-[#8ee035]">
                  <Icon className="h-[18px] w-[18px]" aria-hidden="true" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="text-[14.5px] font-extrabold text-[#eef6ea]">{row.label}</span>
                    {row.badge && <HeaderBadge tone={row.badge.tone}>{row.badge.text}</HeaderBadge>}
                  </span>
                  <span className="mt-0.5 block text-[12px] leading-5 text-[#9fb8a8]">{row.note}</span>
                </span>
                <ChevronLeft className="h-4 w-4 shrink-0 text-[#9fb8a8]" aria-hidden="true" />
              </Link>
            )
          })}
        </div>

        <Link
          to={p('admin/menu')}
          className="mt-3 flex min-h-[68px] items-center gap-3 rounded-2xl border border-white/10 bg-white/[0.02] px-3.5 py-3 transition hover:bg-white/[0.05]"
        >
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-white/[0.06] text-[#9fb8a8]">
            <Settings2 className="h-[18px] w-[18px]" aria-hidden="true" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-[14.5px] font-extrabold text-[#eef6ea]">إعدادات المنيو</span>
            <span className="mt-0.5 block text-[12px] leading-5 text-[#9fb8a8]">الأصناف والأسعار والصور. ليها تبويب في الشريط فوق.</span>
          </span>
          <ChevronLeft className="h-4 w-4 shrink-0 text-[#9fb8a8]" aria-hidden="true" />
        </Link>

        <div className="mt-3 flex min-h-[68px] items-center gap-3 rounded-2xl border border-white/10 bg-white/[0.02] px-3.5 py-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-white/[0.06] text-[#8ee035]">
            <Volume2 className="h-[18px] w-[18px]" aria-hidden="true" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-[14.5px] font-extrabold text-[#eef6ea]">صوت التنبيه</span>
            <span className="mt-0.5 block text-[12px] leading-5 text-[#9fb8a8]">ده نفس الصوت اللي بيشتغل مع كل طلب جديد. دوس جرّبه تسمعه من غير ما تعمل طلب.</span>
            <span className="mt-0.5 block text-[11.5px] leading-5 text-[#7f9a89]">الصوت نفسه من الموقع، ومستواه من زرار الصوت في الموبايل.</span>
          </span>
          <button
            type="button"
            onClick={() => previewAlertChime()}
            className="shrink-0 rounded-xl border border-[#8ee035]/50 bg-[#8ee035]/15 px-3 py-2 text-[12.5px] font-extrabold text-[#c8f08a] transition hover:bg-[#8ee035]/25 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#8ee035]"
          >
            جرّبه
          </button>
        </div>
      </div>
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
