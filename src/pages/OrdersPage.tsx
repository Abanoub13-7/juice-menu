import { useEffect, useState } from 'react'
import { shopAccessWithin } from '../lib/staff'
import { loadAdminSnapshot, saveAdminSnapshot } from '../lib/adminCache'
import { useShop } from '../context/ShopContext'
import { useSearchParams } from 'react-router-dom'
import StaffNav from '../components/StaffNav'
import { useStoreConfig } from '../context/ShopContext'
import { listOrders } from '../lib/orders'
import { getBaristaSession } from '../lib/baristaAuth'
import { getDeliveryOrderInfo } from '../lib/delivery'
import AdminOrdersReviewPage from './AdminOrdersReviewPage'
import AdminDayPage from './AdminDayPage'
import AdminAllOrdersPage from './AdminAllOrdersPage'
import AccessDeniedOrOffline from '../components/AccessDeniedOrOffline'

export type OrdersTab = 'online' | 'day' | 'history'

const TABS: { key: OrdersTab; path: string; label: string }[] = [
  { key: 'online', path: 'admin/orders', label: 'أونلاين' },
  { key: 'day', path: 'admin/day', label: 'اليوم' },
  { key: 'history', path: 'admin/all-orders', label: 'كل الطلبات' },
]

/**
 * The orders, cut three ways - the queue, one trading day, the history - behind one tab
 * row. Each tab keeps its own page and its own data; a tab is mounted the first time it is
 * opened and then only hidden, so switching is instant and nothing is read twice. The URL
 * still names the tab, so a bookmark opens the one it was saved on.
 */
export default function OrdersPage({ initialTab = 'online' }: { initialTab?: OrdersTab }) {
  // The tab lives in the query string, not in the path: changing it is not a route change,
  // so nothing unmounts, nothing is read twice, and a bookmark still opens the same tab.
  const [params, setParams] = useSearchParams()
  const fromQuery = params.get('tab') as OrdersTab | null
  const tab: OrdersTab = fromQuery && ['online', 'day', 'history'].includes(fromQuery) ? fromQuery : initialTab
  const storeConfig = useStoreConfig()
  const shop = useShop()
  const [visited, setVisited] = useState<Set<OrdersTab>>(() => new Set([tab]))
  const [waiting, setWaiting] = useState(0)
  // null while the role is being asked for; a barista is refused here, at the route.
  const [allowed, setAllowed] = useState<boolean | null>(null)

  useEffect(() => {
    setVisited((prev) => (prev.has(tab) ? prev : new Set([...prev, tab])))
  }, [tab])

  // The queue's number on its own tab, so a cashier sees there is work without opening it.
  useEffect(() => {
    let alive = true
    void (async () => {
      const session = await getBaristaSession().catch(() => null)
      const access = await shopAccessWithin(shop.id).catch(() => null)
      if (access?.canManage) {
        // Remembered so the queue opens with the network off: the role cannot be asked for
        // without a connection, and a refusal screen for the owner's own orders is worse
        // than a stale queue.
        if (session) saveAdminSnapshot('orders-access', shop.id, session.user.id, { canManage: true })
        if (alive) setAllowed(true)
        return
      }
      const saved = session ? loadAdminSnapshot<{ canManage: boolean }>('orders-access', shop.id, session.user.id) : null
      if (alive) setAllowed(Boolean(saved?.data.canManage))
    })()
    return () => { alive = false }
  }, [shop.id])

  useEffect(() => {
    let alive = true
    const run = async () => {
      try {
        const session = await getBaristaSession()
        if (!session) return
        const rows = await listOrders(60)
        const info = await getDeliveryOrderInfo(rows.map((o) => o.id))
        if (!alive) return
        const count = rows.filter((o) => o.status === 'new' && (info[o.id]?.channel ?? o.channel) === 'delivery').length
        setWaiting(count)
      } catch {
        /* the tab is a shortcut, not a source of truth: a failed count stays silent */
      }
    }
    void run()
    const timer = window.setInterval(run, 30000)
    return () => { alive = false; window.clearInterval(timer) }
  }, [])

  const label = TABS.find((t) => t.key === tab)?.label ?? ''

  // Every tab's page sets the document title when it mounts, and all three stay mounted, so
  // the last one to mount would name the browser tab. The open tab names it instead.
  useEffect(() => {
    document.title = `${label} · ${storeConfig.nameAr}`
  }, [label, storeConfig.nameAr])

  // The route refuses the role: a barista who types this address is answered here, not
  // shown an empty console.
  if (allowed === false) {
    return (
      <div dir="rtl" className="flex min-h-screen items-center justify-center bg-[#07170f] px-6 text-center text-sm font-bold text-white/60">
        <div>
          <AccessDeniedOrOffline shopId={shop.id} />
          <a href={`/s/${shop.id}/barista`} className="mt-4 inline-flex rounded-full bg-[#8ee035] px-4 py-2 font-bold text-[#07170f]">العودة للطلبات</a>
        </div>
      </div>
    )
  }

  return (
    // The console surface under the tabs as well as under the pages: without it the shop's
    // frame colour showed in the gap around the sticky tab row as a band that did not
    // belong to anything. bg-[#07170f] is the console surface in both themes.
    <div className="min-h-screen bg-[#07170f]">
      <StaffNav admin shell />
      <div className="sticky top-0 z-20 mb-3 flex gap-1.5 border-b border-white/10 bg-[#07170f]/95 px-3 py-2 backdrop-blur sm:px-6" role="tablist" aria-label="الطلبات">
        {TABS.map((entry) => {
          const active = entry.key === tab
          return (
            <button
              key={entry.key}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => {
                if (active) return
                const next = new URLSearchParams(params)
                next.set('tab', entry.key)
                setParams(next, { replace: true })
              }}
              className={`flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-full px-3 text-[13px] font-extrabold transition ${
                active ? 'bg-[#8ee035] text-[#07170f]' : 'bg-white/[0.06] text-white/70 hover:bg-white/10'
              }`}
            >
              {entry.label}
              {entry.key === 'online' && waiting > 0 && (
                <span className={`inline-flex min-w-5 items-center justify-center rounded-full px-1.5 text-[11px] font-bold leading-5 ${active ? 'bg-[#07170f] text-[#8ee035]' : 'bg-[#ff9f1c] text-[#07170f]'}`}>{waiting}</span>
              )}
            </button>
          )
        })}
      </div>
      <div role="tabpanel" aria-label={label} className={tab === 'online' ? '' : 'hidden'}>
        {visited.has('online') && <AdminOrdersReviewPage embedded />}
      </div>
      <div role="tabpanel" aria-label="اليوم" className={tab === 'day' ? '' : 'hidden'}>
        {visited.has('day') && <AdminDayPage embedded />}
      </div>
      <div role="tabpanel" aria-label="كل الطلبات" className={tab === 'history' ? '' : 'hidden'}>
        {visited.has('history') && <AdminAllOrdersPage embedded />}
      </div>
    </div>
  )
}
