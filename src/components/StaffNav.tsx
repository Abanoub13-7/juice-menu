import { useEffect, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { AlertTriangle, Bike, ClipboardList, LayoutDashboard, LogOut, QrCode, ReceiptText, Store, Users } from 'lucide-react'
import { signOutBarista } from '../lib/baristaAuth'
import { amIPlatformAdmin } from '../lib/staff'
import { useShopPath, useShopIfReady, useShopSubscription, useStoreConfig } from '../context/ShopContext'
import { addDays, cairoToday, dayMonth, duePhase, shopBilling, type ShopBilling } from '../lib/platform'
import type { ShopRole } from '../lib/staff'

type Props = { admin?: boolean; role?: ShopRole | null }

/**
 * The staff header, shared by every page of one shop: the board, the menu settings
 * and the staff list. Add a section by adding one entry to the list below.
 */
export default function StaffNav({ admin, role }: Props) {
  const storeConfig = useStoreConfig()
  const subscription = useShopSubscription()
  const suspended = subscription?.subscription_status === 'suspended'
  const shop = useShopIfReady()
  const shopId = shop?.id
  const [billing, setBilling] = useState<ShopBilling | null>(null)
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

  // A shop inside its due day or its grace day keeps working, so warn it before it stops.
  const warning = (() => {
    if (suspended || !billing?.due_on) return null
    const today = cairoToday()
    const phase = duePhase(billing.due_on, billing.grace_days, today)
    if (phase === 'none' || phase === 'upcoming') return null
    const lastOpen = addDays(billing.due_on, billing.grace_days)
    const stops = dayMonth(addDays(lastOpen, 1))
    if (phase === 'due-today') {
      return `الاشتراك مستحق النهارده ولسه ما اتسجلش دفع. آخر يوم للاشتراك ${dayMonth(lastOpen)}، وبعده هيتوقف تلقائي.`
    }
    if (phase === 'grace') {
      return today === lastOpen
        ? `آخر يوم قبل الإيقاف: الاشتراك هيتوقف بكرة الصبح (${stops}) لو ما اتسجلش دفع.`
        : `الاشتراك في فترة السماح: هيتوقف تلقائي ${stops} لو ما اتسجلش دفع.`
    }
    return `الاشتراك المفروض يكون وقف خلاص — كلم صاحب المنصة يسجّل الدفعة.`
  })()
  const p = useShopPath()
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

  // One header on every admin page. A section lights up for its own page and for the
  // pages that belong to it, so a sub-screen never leaves the header with nothing marked.
  const sections: { to: string; label: string; icon?: typeof ReceiptText; show: boolean; activeClass: string; also?: string[] }[] = [
    { to: p('barista'), label: 'الطلبات', icon: ReceiptText, show: true, activeClass: 'bg-[#8ee035] text-[#07170f]' },
    { to: p('admin/orders'), label: 'طلبات أونلاين', icon: ClipboardList, show: manager, activeClass: 'bg-[#8ee035] text-[#07170f]' },
    { to: p('admin/dashboard'), label: 'لوحة التحكم', icon: LayoutDashboard, show: manager, activeClass: 'bg-[#8ee035]/15 text-[#c8f08a]', also: [p('admin/day')] },
    { to: p('admin/menu'), label: 'إعدادات المنيو', show: manager, activeClass: 'bg-[#ff9f1c] text-[#07170f]' },
    { to: p('admin/tables'), label: 'الطاولات', icon: QrCode, show: manager, activeClass: 'bg-[#8ee035]/15 text-[#c8f08a]' },
    { to: p('admin/delivery'), label: 'التوصيل', icon: Bike, show: manager, activeClass: 'bg-[#8ee035]/15 text-[#c8f08a]' },
    { to: p('admin/staff'), label: 'الموظفين', icon: Users, show: manager, activeClass: 'bg-[#8ee035]/15 text-[#c8f08a]' },
  ]

  return (
    <header className="border-b border-white/10 bg-[#07170f]">
      <div className="mx-auto flex max-w-6xl flex-col gap-3 px-3 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-6 sm:py-4">
        <div className="flex items-center justify-between gap-2 sm:contents">
          <Link to={p('barista')} className="min-w-0 max-w-full font-display text-lg font-bold text-[#eef6ea] sm:text-xl">
            <span className="block truncate">{storeConfig.nameAr}</span>
            {storeConfig.nameEn && storeConfig.nameEn !== storeConfig.nameAr && (
              <span dir="ltr" className="block truncate text-[11px] font-normal text-[#7f9a88]">{storeConfig.nameEn}</span>
            )}
          </Link>
          <div className="flex shrink-0 items-center gap-2 sm:order-3">
            <div id="alert-sound-slot" className="flex shrink-0 items-center" />
            {platformAdmin && (
              <Link to="/platform" aria-label="لوحة المنصة" title="لوحة المنصة" className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-white/15 text-[#cfe3d3]">
                <Store className="h-4 w-4" aria-hidden="true" />
              </Link>
            )}
            <button type="button" onClick={() => void signOutBarista()} aria-label="تسجيل الخروج" className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-white/15 text-[#cfe3d3]"><LogOut className="h-4 w-4" aria-hidden="true" /></button>
          </div>
        </div>
        <nav className="flex w-full min-w-0 flex-wrap items-center justify-center gap-x-1 gap-y-0.5 text-[13px] font-bold sm:order-2 sm:w-auto sm:flex-none sm:flex-nowrap sm:justify-end sm:gap-2 sm:text-sm" aria-label="تنقل الموظفين">
          {sections.filter((section) => section.show).map((section) => {
            const Icon = section.icon
            const active = location.pathname === section.to
              || location.pathname.startsWith(`${section.to}/`)
              || (section.also ?? []).some((extra) => location.pathname === extra || location.pathname.startsWith(`${extra}/`))
            return (
              <Link
                key={section.to}
                to={section.to}
                aria-current={active ? 'page' : undefined}
                className={`inline-flex min-h-11 shrink-0 items-center justify-center gap-1 whitespace-nowrap rounded-full px-2.5 sm:min-h-10 sm:px-3 ${active ? section.activeClass : 'text-[#9fb8a8]'}`}
              >
                {Icon && <Icon className="h-3.5 w-3.5 shrink-0 sm:h-4 sm:w-4" aria-hidden="true" />} {section.label}
              </Link>
            )
          })}
        </nav>
      </div>
      {warning && !noticeRead && (
        <div dir="rtl" className="border-t-2 border-[#ff9f1c]/50 bg-[#ff9f1c]/10">
          <div className="mx-auto flex max-w-6xl flex-col gap-2.5 px-3 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-6">
            <div className="flex items-start gap-2.5">
              <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#ff9f1c] text-[#07170f]">
                <AlertTriangle className="h-4 w-4" aria-hidden="true" />
              </span>
              <div>
                <p className="text-[13px] font-bold text-[#ffd7a1]">اشتراك المحل هيتوقف تلقائي</p>
                <p className="mt-0.5 text-[12px] font-bold leading-relaxed text-[#ffd7a1]">{warning}</p>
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
