import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { ChevronLeft, LogOut, Store } from 'lucide-react'
import { getBaristaSession, signOutBarista } from '../lib/baristaAuth'
import { amIPlatformAdmin, friendlyStaffError, myShops, type MyShop } from '../lib/staff'
import { shopPath } from '../lib/shopPath'
import { isSupabaseConfigured } from '../lib/supabase'

const ROLE_AR: Record<string, string> = { owner: 'صاحب المحل', admin: 'مدير', barista: 'باريستا' }

/** The clock a saved list was read at, so the copy can never pass for the live one. */
function clockOf(at: number): string {
  try {
    return new Intl.DateTimeFormat('ar-EG', { hour: 'numeric', minute: '2-digit' }).format(new Date(at))
  } catch {
    return ''
  }
}

/** A promise that gives up after ms. A request that never settles - the shape a dead
 *  network takes, because the client keeps retrying its token in the background - would
 *  otherwise hold the page on «جارٍ التحميل...» for as long as the retries last. */
function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timeout')), ms)
    promise.then(
      (value) => { clearTimeout(timer); resolve(value) },
      (error) => { clearTimeout(timer); reject(error) },
    )
  })
}

/** /shops: the shops this login belongs to. The owner switcher. */
const LAST_LIST_KEY = 'jm-my-shops:last'

/** The last list read on this phone, whatever login read it. Used only when the session
 *  itself could not be read, and the key it was read under cannot be known. */
function readLastList(): { at: number; list: MyShop[] } | null {
  try {
    const raw = window.localStorage.getItem(LAST_LIST_KEY)
    const parsed = raw ? (JSON.parse(raw) as { at?: number; list?: MyShop[] }) : null
    if (parsed && Array.isArray(parsed.list)) return { at: Number(parsed.at) || 0, list: parsed.list }
  } catch {
    return null
  }
  return null
}
export default function ShopsPage() {
  const navigate = useNavigate()
  const [loading, setLoading] = useState(true)
  const [shops, setShops] = useState<MyShop[]>([])
  const [error, setError] = useState<string | null>(null)
  // The list this phone last read, so a dropped connection shows his shops instead of a
  // raw «Failed to fetch». Reading is not a right: the server still decides every action.
  const [offline, setOffline] = useState(false)
  const [savedAt, setSavedAt] = useState<number | null>(null)

  useEffect(() => {
    let cancelled = false
    async function load() {
      if (!isSupabaseConfigured) {
        setError('قاعدة البيانات مش متوصّلة حاليًا')
        setLoading(false)
        return
      }
      // Reading the session is a round trip of its own, and on a dead network it keeps
      // retrying. A session that could not be read is not a signed-out device: only the
      // sign-in form may take that decision, and only from a real answer.
      let session: Awaited<ReturnType<typeof getBaristaSession>> = null
      try {
        session = await withTimeout(getBaristaSession(), 4000)
      } catch {
        session = null
      }
      if (!session) {
        if (cancelled) return
        const last = readLastList()
        if (last) {
          setShops(last.list)
          setSavedAt(last.at)
          setOffline(true)
          setLoading(false)
          return
        }
        if (typeof navigator !== 'undefined' && navigator.onLine === false) {
          setOffline(true)
          setLoading(false)
          return
        }
        navigate('/login', { replace: true })
        return
      }
      const cacheKey = `jm-my-shops:${session.user.id}`
      try {
        const [list, isAdmin] = await withTimeout(Promise.all([myShops(), amIPlatformAdmin()]), 4000)
        if (cancelled) return
        // The platform admin works from the dashboard, so this list is for shop logins only.
        if (isAdmin) {
          navigate('/platform', { replace: true })
          return
        }
        setShops(list)
        setError(null)
        setOffline(false)
        setSavedAt(null)
        try {
          window.localStorage.setItem(cacheKey, JSON.stringify({ at: Date.now(), list }))
          window.localStorage.setItem(LAST_LIST_KEY, JSON.stringify({ at: Date.now(), list }))
        } catch {
          /* no storage: the list still shows for this visit */
        }
      } catch (err) {
        if (cancelled) return
        // Could not ask is not an answer. The list this phone last read is shown, marked as
        // the saved one, and no exception text ever reaches the screen.
        let saved: { at: number; list: MyShop[] } | null = null
        try {
          const raw = window.localStorage.getItem(cacheKey)
          const parsed = raw ? (JSON.parse(raw) as { at?: number; list?: MyShop[] }) : null
          if (parsed && Array.isArray(parsed.list)) saved = { at: Number(parsed.at) || 0, list: parsed.list }
        } catch {
          saved = null
        }
        if (saved) {
          setShops(saved.list)
          setSavedAt(saved.at)
          setOffline(true)
          setError(null)
        } else if (typeof navigator !== 'undefined' && navigator.onLine === false) {
          setOffline(true)
          setError(null)
        } else {
          setError(friendlyStaffError(err, 'تعذر تحميل محلاتك'))
        }
      } finally {
        if (!cancelled) setLoading(false)
      }
    }
    void load()
    // The connection coming back is the moment this list can be itself again.
    const onOnline = () => window.location.reload()
    window.addEventListener('online', onOnline)
    return () => {
      cancelled = true
      window.removeEventListener('online', onOnline)
    }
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

        {offline && (
          <div role="status" className="mb-4 rounded-2xl border border-c-line bg-c-card px-4 py-4">
            <p className="text-[15px] font-bold text-c-ink">مفيش نت دلوقتي</p>
            <p className="mt-1 text-[13px] leading-6 text-c-muted">
              {savedAt
                ? `دي آخر لستة محفوظة على التليفون، اتقرأت ${clockOf(savedAt)}. لسه مسجّل دخول زي ما إنت.`
                : 'لسه مسجّل دخول زي ما إنت، بس مش قادرين نجيب محلاتك من غير شبكة.'}
            </p>
            <button
              type="button"
              onClick={() => { if (typeof navigator === 'undefined' || navigator.onLine !== false) window.location.reload() }}
              className="mt-3 inline-flex min-h-10 items-center rounded-full border border-c-line-strong px-5 text-[14px] font-bold text-c-ink"
            >
              جرّب تاني
            </button>
            <p className="mt-2 text-[12px] text-c-faint">هنحدّث لوحدنا أول ما الشبكة ترجع.</p>
          </div>
        )}

        {!loading && !error && !offline && shops.length === 0 && (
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
