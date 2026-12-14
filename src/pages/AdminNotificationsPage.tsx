import { useCallback, useEffect, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { BellOff, BellRing, Check, ChevronLeft, CircleAlert, CreditCard, Receipt, TimerReset } from 'lucide-react'
import StaffNav from '../components/StaffNav'
import ConsoleSectionNav from '../components/ConsoleSectionNav'
import { CONSOLE_PAGE, ConsoleGlow, ConsoleStyle, PageHeader, counted, count } from '../components/console'
import OfflineBanner from '../components/OfflineBanner'
import { loadAdminSnapshot, preloadAdminSnapshot, useAdminCopy } from '../lib/adminCache'
import { getBaristaSession, lastUserId } from '../lib/baristaAuth'
import { amIPlatformAdmin, savedShopAccess, shopAccessWithin, type ShopRole } from '../lib/staff'
import { useShop, useShopPath } from '../context/ShopContext'
import { isSupabaseConfigured } from '../lib/supabase'
import {
  NotificationError,
  listOwnerNotifications,
  markAllOwnerNotificationsRead,
  markOwnerNotificationsRead,
  type OwnerNotification,
} from '../lib/notifications'
import { BUSINESS_TIME_ZONE, formatMoney, formatOrderDateTime } from '../utils/format'
import { renewalState, reminderLines } from '../lib/renewal'
import AccessDeniedOrOffline from '../components/AccessDeniedOrOffline'

/**
 * /s/<slug>/admin/notifications: what the shop needs from him, in one list.
 *
 * Nothing on this page is stored. Every row is the database's reading of a live row -
 * an order waiting for his approval, a renewal request and the answer to it, a plan or a
 * trial running out - so a row leaves the list when the thing behind it is handled, and
 * nothing here can go out of date. The only thing this page writes is which rows he has
 * read, and that is kept per owner.
 *
 * The bell in the console header carries the same number as this page's unread count.
 */

/** How long ago, in the console's own voice. A date after two days. */
function whenPhrase(iso: string): string {
  const then = new Date(iso).getTime()
  if (Number.isNaN(then)) return ''
  const minutes = Math.floor((Date.now() - then) / 60000)
  if (minutes < 1) return 'الآن'
  if (minutes < 60) return `من ${counted(minutes, 'دقيقة', 'دقيقتين', 'دقايق', 'دقيقة')}`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `من ${counted(hours, 'ساعة', 'ساعتين', 'ساعات', 'ساعة')}`
  if (hours < 48) return 'امبارح'
  return formatOrderDateTime(iso)
}

/** A date as words, not as numbers: an all-numeric date inside an Arabic sentence is
 *  read right to left by the browser and comes out reversed. */
const dateFormatter = new Intl.DateTimeFormat('ar-EG-u-nu-latn', {
  day: 'numeric', month: 'long', year: 'numeric', timeZone: BUSINESS_TIME_ZONE,
})

function datePhrase(value: unknown): string {
  if (typeof value !== 'string' || !value) return ''
  const date = new Date(value.length === 10 ? `${value}T00:00:00` : value)
  return Number.isNaN(date.getTime()) ? value : dateFormatter.format(date)
}

function channelPhrase(value: unknown): string {
  return value === 'pickup' ? 'استلام من المحل' : 'دليفري'
}

/** The sentence for one row. Owner-facing subscription wording stays formal; the order
 *  rows keep the console's everyday voice, the same one the board uses. */
function describe(item: OwnerNotification): { title: string; body: string; note?: string } {
  const d = item.payload || {}
  const amount = typeof d.amount === 'number' ? formatMoney(d.amount) : ''
  const code = typeof d.code === 'string' ? d.code : ''

  switch (item.kind) {
    case 'order':
      return {
        title: 'طلب أونلاين مستني تأكيدك',
        body: [code, amount, channelPhrase(d.channel)].filter(Boolean).join(' · '),
      }
    case 'cancel':
      return {
        title: 'طلب أونلاين اتلغى',
        body: [code, amount, typeof d.reason === 'string' && d.reason ? d.reason : 'العميل لغى الطلب'].filter(Boolean).join(' · '),
      }
    case 'payment_pending':
      return {
        title: 'طلب تجديدك في انتظار تأكيد صاحب المنصة',
        body: [d.plan, amount].filter(Boolean).join(' · ') + ' — أُرسل ' + whenPhrase(String(d.requested_at || item.happened_at)),
      }
    case 'payment_confirmed':
      return {
        title: 'تم تأكيد دفعتك',
        body: [d.plan, amount].filter(Boolean).join(' · '),
        note: d.period_end ? `الاشتراك سارٍ حتى ${datePhrase(d.period_end)}` : undefined,
      }
    case 'payment_rejected':
      return {
        title: 'لم يتم تأكيد الدفعة',
        body: [d.plan, amount, typeof d.note === 'string' ? d.note : ''].filter(Boolean).join(' · '),
      }
    // The daily reminder: the same sentence the countdown uses, so the bell, the page and
    // the subscription screen never say the number differently.
    case 'plan':
    case 'trial': {
      const onTrial = item.kind === 'trial'
      const days = typeof d.days === 'number' ? d.days : Number(d.days)
      const until = onTrial ? d.until : d.due_on
      const lines = reminderLines({
        state: renewalState(Number.isFinite(days) ? days : null),
        days: Number.isFinite(days) ? days : null,
        onTrial,
        until: typeof until === 'string' ? until : null,
      })
      const day = typeof until === 'string' && until ? datePhrase(until) : ''
      const note = day ? (days < 0 ? `كان ينتهي في ${day}` : `ينتهي في ${day}`) : undefined
      return { title: lines.title, body: lines.body, note }
    }
    default:
      return { title: 'إشعار', body: '' }
  }
}

function KindIcon({ kind }: { kind: OwnerNotification['kind'] }) {
  const common = 'h-4 w-4'
  if (kind === 'order') return <BellRing className={common} aria-hidden="true" />
  if (kind === 'cancel') return <CircleAlert className={common} aria-hidden="true" />
  if (kind === 'plan' || kind === 'trial') return <TimerReset className={common} aria-hidden="true" />
  if (kind === 'payment_pending') return <Receipt className={common} aria-hidden="true" />
  return <CreditCard className={common} aria-hidden="true" />
}

/** The one colour a row carries: what needs him now, what is merely news. */
function toneFor(kind: OwnerNotification['kind']): string {
  if (kind === 'order') return 'border-[#ff9f1c]/35 bg-[#ff9f1c]/15 text-[#ffcf8a]'
  if (kind === 'cancel' || kind === 'payment_rejected' || kind === 'plan' || kind === 'trial') {
    return 'border-white/10 bg-white/[0.06] text-[#eef6ea]'
  }
  return 'border-[#8ee035]/30 bg-[#8ee035]/15 text-[#b9ef7a]'
}

/** What the notifications page saves: the list it drew and the seat it opened under. */
type NotificationsCopy = { canManage: boolean; role: ShopRole | null; items: OwnerNotification[]; unread: number }

export default function AdminNotificationsPage() {
  const location = useLocation()
  const p = useShopPath()
  const navigate = useNavigate()
  const shop = useShop()
  // The phone's own copy first: the notifications it last read and the seat it got here.
  const seedUser = lastUserId()
  const seedCopy = seedUser ? loadAdminSnapshot<NotificationsCopy>('notifications', shop.id, seedUser) : null
  const seedAccess = savedShopAccess(shop.id)
  const [role, setRole] = useState<ShopRole | null>(seedAccess?.role ?? seedCopy?.data.role ?? null)
  const [admin, setAdmin] = useState(Boolean(seedAccess?.platformAdmin))
  const [checking, setChecking] = useState(!seedCopy && !seedAccess)
  const [allowed, setAllowed] = useState(
    Boolean(seedAccess?.canManage) || Boolean(seedCopy?.data.canManage),
  )
  const [userId, setUserId] = useState<string | null>(seedUser)
  // What this phone last saw here, so the list opens with no connection instead of the
  // owner being told the screen is not his. The seat travels with the copy, and nothing is
  // saved while the seat is refused.
  const copy = useAdminCopy<NotificationsCopy>('notifications', shop.id, userId)
  // IndexedDB holds the whole copy; reading it is local and costs milliseconds.
  useEffect(() => {
    if (seedCopy || !seedUser) return
    let cancelled = false
    void preloadAdminSnapshot('notifications', shop.id, seedUser).then(() => {
      if (cancelled) return
      const copy = loadAdminSnapshot<NotificationsCopy>('notifications', shop.id, seedUser)
      if (!copy) return
      setItems(copy.data.items)
      setUnread(copy.data.unread)
      setRole((current) => current ?? copy.data.role)
      setAllowed((current) => current || copy.data.canManage)
      setChecking(false)
      setLoading(false)
    })
    return () => { cancelled = true }
  }, [seedCopy, seedUser, shop.id])

  const [items, setItems] = useState<OwnerNotification[]>(seedCopy?.data.items ?? [])
  const [unread, setUnread] = useState(seedCopy?.data.unread ?? 0)
  const [loading, setLoading] = useState(!seedCopy)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let cancelled = false
    async function evaluate() {
      if (!isSupabaseConfigured) return setChecking(false)
      const session = await getBaristaSession()
      if (!session) {
        if (!cancelled) { setChecking(false); setAllowed(false); navigate('/login', { replace: true, state: { from: location.pathname } }) }
        return
      }
      const access = await shopAccessWithin(shop.id).catch(() => null)
      const platformAdmin = await amIPlatformAdmin().catch(() => false)
      if (cancelled) return
      setRole(access?.role ?? null)
      setAdmin(platformAdmin)
      setUserId(session.user.id)
      const saved = access?.canManage ? null : loadAdminSnapshot<NotificationsCopy>('notifications', shop.id, session.user.id)
      setRole(access?.role ?? saved?.data.role ?? null)
      setAllowed(Boolean(access?.canManage) || platformAdmin || Boolean(saved?.data.canManage))
      setChecking(false)
    }
    void evaluate()
    return () => { cancelled = true }
  }, [shop.id])

  const load = useCallback(async () => {
    try {
      const feed = await listOwnerNotifications()
      setItems(feed.items)
      setUnread(feed.unread)
      setError(null)
      if (userId) copy.save({ canManage: true, role, items: feed.items, unread: feed.unread })
    } catch (err) {
      const saved = copy.restore()
      if (saved) {
        setItems(saved.items)
        setUnread(saved.unread)
        setError(null)
      } else {
        setError(err instanceof NotificationError ? err.userMessage : 'تعذر تحميل الإشعارات')
      }
    } finally {
      setLoading(false)
    }
  }, [copy.restore, copy.save, role, userId])

  useEffect(() => {
    if (!allowed) return
    void load()
    // A new order lands here without a reload: the push worker says so the moment it
    // happens, and a slow poll covers a phone with no push. The board's two-and-a-half
    // second feed is deliberately not used - this page does not need to be that eager.
    const refresh = () => { void load().catch(() => undefined) }
    const listens = typeof navigator !== 'undefined' && 'serviceWorker' in navigator
    const onMessage = (event: MessageEvent) => {
      const data = event.data as { type?: string } | null
      if (data?.type === 'order-alert') refresh()
    }
    if (listens) navigator.serviceWorker.addEventListener('message', onMessage)
    const poll = window.setInterval(refresh, 60000)
    return () => {
      window.clearInterval(poll)
      if (listens) navigator.serviceWorker.removeEventListener('message', onMessage)
    }
  }, [allowed, load])

  async function open(item: OwnerNotification) {
    // Reading it clears the bell even if the tap navigates away first.
    if (!item.read) {
      setItems((rows) => rows.map((row) => (row.key === item.key ? { ...row, read: true } : row)))
      setUnread((value) => Math.max(0, value - 1))
      void markOwnerNotificationsRead([item.key]).catch(() => undefined)
    }
    if (item.href) navigate(p(item.href))
  }

  async function readAll() {
    setBusy(true)
    try {
      await markAllOwnerNotificationsRead()
      setItems((rows) => rows.map((row) => ({ ...row, read: true })))
      setUnread(0)
    } catch {
      setError('تعذر تعليم الإشعارات كمقروءة')
    } finally {
      setBusy(false)
    }
  }

  if (!isSupabaseConfigured) return <Centered>الإشعارات غير متاحة — لم يتم ربط قاعدة البيانات بعد</Centered>
  if (checking) return <Centered>جارِ التحقق من الدخول...</Centered>
  if (!allowed) return <Centered><AccessDeniedOrOffline shopId={shop.id} /></Centered>

  return (
    <div dir="rtl" className={`${CONSOLE_PAGE} pf-console`}>
      <ConsoleStyle />
      <ConsoleGlow />
      <StaffNav admin={admin} role={role} shell />
      <div className="relative z-10 mx-auto w-full max-w-3xl pt-4">
        <PageHeader
          brand={{ color: shop.brand_color, logo: shop.logo_url, name: shop.name_ar }}
          title="الإشعارات"
          subtitle="كل اللي محتاج منك تصرف، الأحدث الأول. الإشعار يختفي من هنا لما تحل اللي وراه."
          badge={unread > 0 ? <span className="rounded-full bg-[#ff9f1c] px-2.5 py-1 text-[11.5px] font-bold text-[#07170f]">{count(unread)} جديد</span> : undefined}
        />
        {copy.offline && (
          <OfflineBanner
            offline
            savedAt={copy.savedAt}
            pending={0}
            failed={[]}
            syncing={false}
            keptLabel="إشعارات"
            onSync={() => { void load().catch(() => undefined) }}
            onDropFailed={() => undefined}
          />
        )}
        <ConsoleSectionNav current="notifications" />

        {unread > 0 && (
          <div className="mb-3 flex items-center justify-between gap-2">
            <p className="text-[12px] font-bold text-[#9fb8a8]">{count(unread)} إشعار محتاج نظرك</p>
            <button
              type="button"
              onClick={() => { void readAll() }}
              disabled={busy}
              className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-white/10 px-3 text-[12px] font-bold text-[#eef6ea] disabled:opacity-50"
            >
              <Check className="h-3.5 w-3.5" aria-hidden="true" />
              تعليم الكل كمقروء
            </button>
          </div>
        )}

        {loading && <p className="py-10 text-center text-[13px] font-bold text-[#9fb8a8]">جارِ التحميل...</p>}

        {!loading && error && (
          <div className="rounded-[24px] border border-white/10 bg-white/[0.045] p-4 text-[13px] font-bold text-[#eef6ea]">
            {error}
            <button type="button" onClick={() => { void load() }} className="ms-2 underline">حاول تاني</button>
          </div>
        )}

        {!loading && !error && items.length === 0 && (
          <div className="mt-6 rounded-[28px] border border-white/10 bg-white/[0.045] px-5 py-12 text-center">
            <span className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl border border-white/10 bg-white/[0.06] text-[#8ee035]">
              <BellOff className="h-5 w-5" aria-hidden="true" />
            </span>
            <p className="text-[15px] font-bold text-white">مفيش حاجة محتاجة منك دلوقتي</p>
            <p className="mx-auto mt-1.5 max-w-[34ch] text-[12.5px] leading-6 text-white/50">
              لما يوصل طلب أونلاين مستني تأكيدك، أو يحتاج اشتراكك تجديد، هيظهر هنا ومعاه رقم على الجرس.
            </p>
          </div>
        )}

        {!loading && !error && items.length > 0 && (
          <ul className="mt-1 flex flex-col gap-2">
            {items.map((item) => {
              const { title, body, note } = describe(item)
              return (
                <li key={item.key}>
                  <button
                    type="button"
                    onClick={() => { void open(item) }}
                    className={`flex w-full items-start gap-3 rounded-[22px] border p-3 text-start transition ${
                      item.read ? 'border-white/10 bg-white/[0.03]' : 'border-white/15 bg-white/[0.07]'
                    }`}
                  >
                    <span className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border ${toneFor(item.kind)}`}>
                      <KindIcon kind={item.kind} />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-1.5">
                        <span className={`block truncate text-[13.5px] font-bold ${item.read ? 'text-white/70' : 'text-white'}`}>{title}</span>
                        {!item.read && <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#ff9f1c]" aria-label="غير مقروء" />}
                      </span>
                      {body && <span className="mt-0.5 block text-[12px] leading-5 text-white/50">{body}</span>}
                      {note && <span className="mt-0.5 block text-[12px] leading-5 text-white/50">{note}</span>}
                      <span className="mt-1 block text-[11px] font-bold text-[#9fb8a8]">{whenPhrase(item.happened_at)}</span>
                    </span>
                    <ChevronLeft className="mt-1.5 h-4 w-4 shrink-0 text-[#9fb8a8]" aria-hidden="true" />
                  </button>
                </li>
              )
            })}
          </ul>
        )}
      </div>
    </div>
  )
}

function Centered({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-screen items-center justify-center bg-[#07170f] px-6 text-center text-sm font-bold text-[#9fb8a8]">
      {children}
    </div>
  )
}
