import { useEffect, useState } from 'react'
import Header from '../components/Header'
import CategoryNav from '../components/CategoryNav'
import ProductGrid from '../components/ProductGrid'
import Footer from '../components/Footer'
import SearchOverlay from '../components/SearchOverlay'
import CartButton from '../components/CartButton'
import CartDrawer from '../components/CartDrawer'
import StoreInfo from '../components/StoreInfo'
import { menu } from '../data/menu'
import { useActiveSection } from '../hooks/useActiveSection'
import { useLiveMenu } from '../hooks/useLiveMenu'
import { ArrowDown, Leaf, ClipboardList, Clock3, ChevronLeft } from 'lucide-react'
import { Link } from 'react-router-dom'
import { getStoredCustomerOrders, forgetCustomerOrder, setActiveCustomerOrderToken, type StoredCustomerOrder } from '../lib/customerOrderStorage'
import { getOrderByToken } from '../lib/orders'
import { ORDER_STATUS_LABELS_AR, type OrderStatus } from '../types/order'
import { useShopIfReady, useShopPath, useShopSubscription } from '../context/ShopContext'
import ShopUnavailable from '../components/ShopUnavailable'

export default function MenuPage() {
  const p = useShopPath()
  const subscription = useShopSubscription()
  const shop = useShopIfReady()
  const [searchOpen, setSearchOpen] = useState(false)
  const [cartOpen, setCartOpen] = useState(false)
  const [savedOrders, setSavedOrders] = useState<StoredCustomerOrder[]>([])
  const [orderStatuses, setOrderStatuses] = useState<Record<string, OrderStatus | 'loading' | 'unavailable'>>({})
  const { categories, error } = useLiveMenu()
  const { activeId, registerSection, scrollToSection } = useActiveSection(menu[0].id)
  useEffect(() => {
    const refreshSavedOrders = () => setSavedOrders(getStoredCustomerOrders())
    refreshSavedOrders()
    window.addEventListener('focus', refreshSavedOrders)
    window.addEventListener('pageshow', refreshSavedOrders)
    return () => {
      window.removeEventListener('focus', refreshSavedOrders)
      window.removeEventListener('pageshow', refreshSavedOrders)
    }
  }, [])

  useEffect(() => {
    let cancelled = false
    async function refreshStatuses() {
      const entries = getStoredCustomerOrders()
      setSavedOrders(entries)
      const statuses: Record<string, OrderStatus | 'loading' | 'unavailable'> = {}
      await Promise.all(entries.map(async (entry) => {
        try {
          const order = await getOrderByToken(entry.token)
          if (order) statuses[entry.token] = order.status
          else { statuses[entry.token] = 'unavailable'; forgetCustomerOrder(entry.token) }
        } catch { statuses[entry.token] = 'unavailable' }
      }))
      if (!cancelled) {
        setOrderStatuses(statuses)
        setSavedOrders(getStoredCustomerOrders())
      }
    }
    if (savedOrders.length) void refreshStatuses()
    else setOrderStatuses({})
    return () => { cancelled = true }
    // savedOrders length is enough to revalidate when entries are restored/removed.
  }, [savedOrders.length])

  const scrollToStoreInfo = () => {
    document.getElementById('store-info')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  // A suspended shop shows a message instead of the menu and the order form. The order
  // itself is refused by the database, so hiding the UI is not what stops it.
  if (subscription?.subscription_status === 'suspended') {
    return <ShopUnavailable nameAr={shop?.name_ar ?? ''} nameEn={shop?.name_en ?? null} phone={shop?.phone ?? null} />
  }

  if (error) {
    return <div dir="rtl" className="flex min-h-screen items-center justify-center bg-[#fbfaf6] px-6 text-center text-[#687268]">تعذر تحميل المنيو الحالية. برجاء المحاولة لاحقًا.</div>
  }

  return (
    <div className="min-h-screen flex flex-col">
      <Header onSearchOpen={() => setSearchOpen(true)} onStoreInfoOpen={scrollToStoreInfo} />
      <CategoryNav categories={categories} activeId={activeId} onSelect={scrollToSection} />

      {savedOrders.length > 0 && (
        <section dir="rtl" aria-label="طلباتك السابقة" className="mx-auto mt-4 w-full max-w-6xl px-4 sm:px-6">
          <div className="overflow-hidden rounded-2xl border border-[#e8e0d2] bg-white shadow-sm">
            <div className="flex items-center gap-3 border-b border-[#f0ece4] px-4 py-3">
              <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#eaf4ed] text-[#2f805e]"><ClipboardList className="h-5 w-5" /></span>
              <div className="min-w-0 flex-1">
                <h2 className="font-bold text-[#20352a]">طلباتك خلال آخر 24 ساعة</h2>
                <p className="mt-0.5 text-xs text-[#7c847b]">اختار أي طلب علشان تتابع مرحلته الحالية</p>
              </div>
              <span className="rounded-full bg-[#f7f3eb] px-2.5 py-1 text-xs font-bold text-[#687268]">{savedOrders.length}</span>
            </div>
            <div className="divide-y divide-[#f0ece4]">
              {savedOrders.map((entry) => {
                const status = orderStatuses[entry.token]
                return (
                  <div key={entry.token} className="flex items-center gap-3 px-4 py-3">
                    <div className="min-w-0 flex-1">
                      <p dir="ltr" className="w-fit font-mono text-sm font-bold text-[#20352a]">{entry.displayCode}</p>
                      <p className="mt-1 flex items-center gap-1 text-[11px] text-[#8a9187]"><Clock3 className="h-3 w-3" />{new Date(entry.createdAt).toLocaleString('ar-EG')}</p>
                      <p className="mt-1 text-xs font-semibold text-[#2f805e]">{status && status !== 'loading' && status !== 'unavailable' ? ORDER_STATUS_LABELS_AR[status] : status === 'unavailable' ? 'تعذر التحقق من الحالة' : 'جارِ تحديث الحالة...'}</p>
                    </div>
                    <Link to={p('order')} state={{ token: entry.token }} onClick={() => setActiveCustomerOrderToken(entry.token)} className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[#2f805e] px-3 py-2 text-xs font-bold text-white hover:bg-[#276d4f]">متابعة <ChevronLeft className="h-4 w-4" /></Link>
                  </div>
                )
              })}
            </div>
          </div>
        </section>
      )}

      <section className="mx-auto grid w-full max-w-6xl gap-5 px-4 pb-2 pt-6 sm:px-6 md:grid-cols-[1.1fr_.9fr] md:items-center md:pt-10">
        <div className="rounded-[28px] bg-[#2f805e] px-6 py-8 text-white shadow-[0_18px_45px_rgba(47,128,94,0.2)] sm:px-10 sm:py-10">
          <span className="mb-4 inline-flex items-center gap-2 rounded-full bg-white/15 px-3 py-1 text-xs font-bold text-[#fbd27d]"><Leaf className="h-3.5 w-3.5" /> طازة كل يوم</span>
          <h2 className="font-display text-3xl font-bold leading-tight sm:text-4xl">طعم الفاكهة على أصوله</h2>
          <p className="mt-3 max-w-md text-sm leading-7 text-white/75">اختار عصيرك المفضل، حدد الحجم، وخلّي طلبك علينا.</p>
          <button type="button" onClick={() => scrollToSection(categories[0].id)} className="mt-6 inline-flex items-center gap-2 rounded-full bg-[#f29a4a] px-5 py-3 text-sm font-extrabold text-[#392313] shadow-sm active:scale-95">
            تصفح المنيو <ArrowDown className="h-4 w-4" />
          </button>
        </div>
        <div className="relative hidden min-h-[230px] overflow-hidden rounded-[28px] bg-[#f4d77e] md:block">
          <img src="https://images.unsplash.com/photo-1600271886742-f049cd451bba?auto=format&fit=crop&w=900&q=82" alt="عصير برتقال طازج" width="900" height="600" className="h-full w-full object-cover mix-blend-multiply" />
          <div className="absolute inset-0 bg-gradient-to-l from-[#f4d77e]/10 to-[#2f805e]/20" />
        </div>
      </section>

      <main className="flex-1 pb-24">
        <ProductGrid categories={categories} registerSection={registerSection} />

        <StoreInfo />
      </main>

      <Footer />

      <CartButton onOpen={() => setCartOpen(true)} />

      {searchOpen && <SearchOverlay categories={categories} onClose={() => setSearchOpen(false)} />}
      {cartOpen && <CartDrawer onClose={() => setCartOpen(false)} />}
    </div>
  )
}
