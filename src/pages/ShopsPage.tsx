import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { ChevronLeft, LogOut, Plus, Store } from 'lucide-react'
import { getBaristaSession, signOutBarista } from '../lib/baristaAuth'
import { amIPlatformAdmin, friendlyStaffError, myShops, type MyShop } from '../lib/staff'
import { platformOverview, type PlatformShopRow } from '../lib/platform'
import { shopPath } from '../lib/shopPath'
import { isSupabaseConfigured } from '../lib/supabase'

const ROLE_AR: Record<string, string> = { owner: 'صاحب المحل', admin: 'مدير', barista: 'باريستا' }

/** /shops: the shops this login belongs to. The owner switcher. */
export default function ShopsPage() {
  const navigate = useNavigate()
  const [loading, setLoading] = useState(true)
  const [shops, setShops] = useState<MyShop[]>([])
  const [platformAdmin, setPlatformAdmin] = useState(false)
  const [allShops, setAllShops] = useState<PlatformShopRow[]>([])
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    async function load() {
      if (!isSupabaseConfigured) {
        setError('قاعدة البيانات مش متوصّلة حاليًا')
        setLoading(false)
        return
      }
      const session = await getBaristaSession()
      if (!session) {
        navigate('/login', { replace: true })
        return
      }
      try {
        const [list, isAdmin] = await Promise.all([myShops(), amIPlatformAdmin()])
        if (cancelled) return
        setShops(list)
        setPlatformAdmin(isAdmin)
        if (isAdmin) {
          const every = await platformOverview().catch(() => [])
          if (!cancelled) setAllShops(every)
        }
      } catch (err) {
        if (!cancelled) setError(friendlyStaffError(err, 'تعذر تحميل محلاتك'))
      } finally {
        if (!cancelled) setLoading(false)
      }
    }
    void load()
    return () => { cancelled = true }
  }, [navigate])

  return (
    <div className="min-h-screen bg-[#fbfaf6] px-4 py-8 text-[#20352a]">
      <div className="mx-auto w-full max-w-2xl">
        <header className="mb-6 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h1 className="font-display text-2xl font-bold">{platformAdmin ? 'المحلات' : 'محلاتي'}</h1>
            <p className="mt-1 text-sm text-[#687268]">
              {platformAdmin ? 'كل محلات المنصة في مكان واحد، اختار واحد تدخله' : 'اختار المحل اللي هتشتغل فيه'}
            </p>
          </div>
          {platformAdmin && (
            <Link
              to="/platform"
              className="shrink-0 whitespace-nowrap rounded-full bg-[#2f805e] px-4 py-2 text-xs font-bold text-white"
            >
              لوحة المنصة
            </Link>
          )}
          <button
            type="button"
            onClick={() => void signOutBarista().then(() => navigate('/login', { replace: true }))}
            aria-label="تسجيل الخروج"
            className="flex h-10 w-10 items-center justify-center rounded-full border border-[#e5ded1] text-[#667367]"
          >
            <LogOut className="h-4 w-4" aria-hidden="true" />
          </button>
        </header>

        {loading && <p className="text-sm text-[#687268]">جارٍ التحميل...</p>}
        {error && <p className="rounded-xl bg-[#fdecec] px-4 py-3 text-sm text-[#9b2c2c]">{error}</p>}

        {!loading && !error && !platformAdmin && shops.length === 0 && (
          <div className="rounded-2xl border border-[#e8e0d2] bg-white p-6 text-center">
            <Store className="mx-auto h-8 w-8 text-[#b7ab95]" aria-hidden="true" />
            <p className="mt-3 font-bold">الحساب ده مش تابع لأي محل لسه</p>
            <p className="mt-1 text-sm text-[#687268]">كلّم صاحب المنصة يضيفك على المحل.</p>
          </div>
        )}

        <ul className="space-y-3">
          {!platformAdmin && shops.map((shop) => (
            <li key={shop.shop_id}>
              <Link
                to={shopPath(shop.shop_id, 'barista')}
                className="flex items-center justify-between gap-3 rounded-2xl border border-[#e8e0d2] bg-white px-4 py-4 active:scale-[0.99]"
              >
                <span className="min-w-0">
                  <span className="block truncate font-display text-lg font-bold">{shop.name_ar}</span>
                  <span className="mt-0.5 block text-xs text-[#687268]">
                    {shop.name_en ? `${shop.name_en} · ` : ''}{shop.shop_id}
                    {!shop.is_active && ' · متوقف'}
                  </span>
                </span>
                <span className="flex shrink-0 items-center gap-2">
                  <span className="rounded-full bg-[#eef5f1] px-3 py-1 text-xs font-bold text-[#2f805e]">{ROLE_AR[shop.role] ?? shop.role}</span>
                  <ChevronLeft className="h-4 w-4 text-[#b7ab95]" aria-hidden="true" />
                </span>
              </Link>
            </li>
          ))}
        </ul>

        {!loading && !error && platformAdmin && allShops.length > 0 && (
          <section className="mt-6">
            <p className="mb-2 text-sm font-bold">كل المحلات ({allShops.length})</p>
            <ul className="space-y-3">
              {allShops.map((shop) => (
                <li key={shop.shop_id}>
                  <Link
                    to={shopPath(shop.shop_id, 'barista')}
                    className="flex items-center justify-between gap-3 rounded-2xl border border-[#e8e0d2] bg-white px-4 py-4 active:scale-[0.99]"
                  >
                    <span className="min-w-0">
                      <span className="block truncate font-display text-lg font-bold">{shop.name_ar}</span>
                      <span className="mt-0.5 block truncate text-xs text-[#687268]" dir="ltr">{shop.owner_emails || 'مفيش إيميل لصاحب المحل'}</span>
                    </span>
                    <ChevronLeft className="h-4 w-4 shrink-0 text-[#b7ab95]" aria-hidden="true" />
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}

        {platformAdmin && (
          <Link
            to="/shops/new"
            className="mt-6 flex items-center justify-center gap-2 rounded-full bg-[#2f805e] px-5 py-3 font-bold text-white active:scale-[0.99]"
          >
            <Plus className="h-4 w-4" aria-hidden="true" /> إضافة محل جديد
          </Link>
        )}
      </div>
    </div>
  )
}
