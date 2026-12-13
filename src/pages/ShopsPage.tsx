import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { ChevronLeft, LogOut, Store } from 'lucide-react'
import { getBaristaSession, signOutBarista } from '../lib/baristaAuth'
import { amIPlatformAdmin, friendlyStaffError, myShops, type MyShop } from '../lib/staff'
import { shopPath } from '../lib/shopPath'
import { isSupabaseConfigured } from '../lib/supabase'

const ROLE_AR: Record<string, string> = { owner: 'صاحب المحل', admin: 'مدير', barista: 'باريستا' }

/** /shops: the shops this login belongs to. The owner switcher. */
export default function ShopsPage() {
  const navigate = useNavigate()
  const [loading, setLoading] = useState(true)
  const [shops, setShops] = useState<MyShop[]>([])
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
        // The platform admin works from the dashboard, so this list is for shop logins only.
        if (isAdmin) {
          navigate('/platform', { replace: true })
          return
        }
        setShops(list)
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
    <div className="min-h-screen bg-c-paper px-4 py-8 text-c-body">
      <div className="mx-auto w-full max-w-2xl lg:max-w-4xl">
        <header className="mb-6 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h1 className="font-display text-[24px] font-bold leading-tight text-c-ink">محلاتي</h1>
            <p className="mt-1 text-[14px] leading-6 text-c-muted">اختار المحل اللي هتشتغل فيه</p>
          </div>
          <button
            type="button"
            onClick={() => void signOutBarista().then(() => navigate('/login', { replace: true }))}
            aria-label="تسجيل الخروج"
            className="flex h-11 w-11 items-center justify-center rounded-full border border-c-line bg-c-card text-c-muted transition hover:border-c-line-strong hover:text-c-ink"
          >
            <LogOut className="h-4 w-4" aria-hidden="true" />
          </button>
        </header>

        {loading && <p className="text-[14px] leading-6 text-c-muted">جارٍ التحميل...</p>}
        {error && <p role="alert" className="rounded-xl bg-c-danger/10 px-4 py-3 text-[14px] leading-6 font-bold text-c-danger">{error}</p>}

        {!loading && !error && shops.length === 0 && (
          <div className="rounded-2xl border border-c-line bg-c-card p-6 text-center">
            <Store className="mx-auto h-8 w-8 text-c-faint" aria-hidden="true" />
            <p className="mt-3 text-[16px] font-bold text-c-ink">الحساب ده مش تابع لأي محل لسه</p>
            <p className="mt-1 text-[14px] leading-6 text-c-muted">كلّم صاحب المنصة يضيفك على المحل.</p>
          </div>
        )}

        <ul className="space-y-3">
          {shops.map((shop) => (
            <li key={shop.shop_id}>
              <Link
                to={shopPath(shop.shop_id, 'barista')}
                className="flex min-h-[76px] items-center justify-between gap-3 rounded-2xl border border-c-line bg-c-card px-4 py-4 transition hover:border-c-line-strong active:scale-[0.99]"
              >
                <span className="min-w-0">
                  <span className="block truncate font-display text-[17px] font-bold leading-6 text-c-ink">{shop.name_ar}</span>
                  <span className="mt-0.5 block text-[13px] leading-5 text-c-muted">
                    {shop.name_en ? `${shop.name_en} · ` : ''}{shop.shop_id}
                    {!shop.is_active && ' · متوقف'}
                  </span>
                </span>
                <span className="flex shrink-0 items-center gap-2">
                  <span className="rounded-full bg-c-sunken px-3 py-1 text-[13px] font-bold text-c-ink">{ROLE_AR[shop.role] ?? shop.role}</span>
                  <ChevronLeft className="h-4 w-4 text-c-faint" aria-hidden="true" />
                </span>
              </Link>
            </li>
          ))}
        </ul>

      </div>
    </div>
  )
}
