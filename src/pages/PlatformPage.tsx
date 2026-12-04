import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { QRCodeSVG } from 'qrcode.react'
import { ChevronLeft, Copy, ExternalLink, RefreshCw, Share2, Trash2 } from 'lucide-react'
import { getBaristaSession } from '../lib/baristaAuth'
import { amIPlatformAdmin } from '../lib/staff'
import { platformOverview, resetAccountPassword, subscribeToOrders, type PlatformShopRow, type ResetResult, type ShopDeleteResult } from '../lib/platform'
import DeleteShopDialog from '../components/DeleteShopDialog'
import { isSupabaseConfigured } from '../lib/supabase'

function money(value: number) {
  return `${Number(value).toLocaleString('ar-EG')} ج.م`
}

function count(value: number) {
  return Number(value).toLocaleString('ar-EG')
}

function lastOrderLabel(iso: string | null) {
  if (!iso) return 'لسه مفيش طلبات'
  return new Date(iso).toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' })
}

/** /platform: every shop, what it did today, and the links the platform owner hands out. */
export default function PlatformPage() {
  const navigate = useNavigate()
  const [loading, setLoading] = useState(true)
  const [allowed, setAllowed] = useState(false)
  const [rows, setRows] = useState<PlatformShopRow[]>([])
  const [error, setError] = useState<string | null>(null)
  const [copied, setCopied] = useState<string | null>(null)
  const [live, setLive] = useState(false)
  const [me, setMe] = useState<string | null>(null)
  const [resetting, setResetting] = useState<string | null>(null)
  const [reset, setReset] = useState<ResetResult | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<PlatformShopRow | null>(null)
  const [deleted, setDeleted] = useState<string | null>(null)
  const refreshRef = useRef<() => void>(() => {})

  const load = useCallback(async () => {
    try {
      const list = await platformOverview()
      setRows(list)
      setError(null)
    } catch {
      setError('تعذر تحميل بيانات المحلات')
    }
  }, [])

  useEffect(() => {
    refreshRef.current = () => void load()
  }, [load])

  useEffect(() => {
    let cancelled = false
    async function check() {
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
      setMe(session.user?.email ?? null)
      const isAdmin = await amIPlatformAdmin().catch(() => false)
      if (cancelled) return
      setAllowed(isAdmin)
      if (isAdmin) await load()
      if (!cancelled) setLoading(false)
    }
    void check()
    return () => { cancelled = true }
  }, [navigate, load])

  useEffect(() => {
    if (!allowed) return
    const stop = subscribeToOrders(() => refreshRef.current())
    setLive(true)
    return () => {
      setLive(false)
      stop()
    }
  }, [allowed])

  async function copy(text: string, key: string) {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(key)
      window.setTimeout(() => setCopied(null), 2000)
    } catch {
      setError('مش قادر أنسخ، انسخ الرابط بإيدك')
    }
  }

  async function newPassword(email: string) {
    const ok = window.confirm(
      `هيتعمل كلمة مرور جديدة لـ ${email}.\n\nكلمة المرور القديمة مش هتشتغل بعدها، والحساب هيتسجّل خروج من كل الأجهزة.\n\nتكمل؟`,
    )
    if (!ok) return
    setResetting(email)
    setError(null)
    try {
      const result = await resetAccountPassword(email)
      setReset(result)
    } catch {
      setError('تعذر تغيير كلمة المرور، جرّب تاني')
    } finally {
      setResetting(null)
    }
  }

  async function share(url: string, shopName: string, key: string) {
    const text = `منيو ${shopName}: ${url}`
    try {
      if (navigator.share) {
        await navigator.share({ title: shopName, text, url })
        return
      }
    } catch {
      // the user closed the share sheet: fall back to copying, never to an error
    }
    await copy(text, key)
  }

  const origin = window.location.origin
  const totals = rows.reduce(
    (acc, row) => ({ orders: acc.orders + row.orders_today, revenue: acc.revenue + Number(row.revenue_today) }),
    { orders: 0, revenue: 0 },
  )

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#fbfaf6] text-sm text-[#687268]">
        بنحمّل المحلات...
      </div>
    )
  }

  if (!allowed) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-[#fbfaf6] px-6 text-center">
        <p className="text-sm text-[#687268]">الصفحة دي لصاحب المنصة بس</p>
        <Link to="/shops" className="text-sm font-bold text-[#2f805e]">كل المحلات</Link>
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-[#fbfaf6] px-4 py-8 text-[#20352a]">
      <div className="mx-auto w-full max-w-4xl">
        <header className="mb-6 flex items-center justify-between gap-3">
          <div>
            <h1 className="font-display text-2xl font-bold">لوحة المنصة</h1>
            <p className="mt-1 text-sm text-[#687268]">
              {count(rows.length)} محل · {count(totals.orders)} طلب النهارده · {money(totals.revenue)}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void load()}
              aria-label="تحديث"
              className="flex h-10 w-10 items-center justify-center rounded-full border border-[#e5ded1] text-[#667367]"
            >
              <RefreshCw className="h-4 w-4" aria-hidden="true" />
            </button>
            <Link to="/shops" aria-label="رجوع" className="flex h-10 w-10 items-center justify-center rounded-full border border-[#e5ded1] text-[#667367]">
              <ChevronLeft className="h-5 w-5" aria-hidden="true" />
            </Link>
          </div>
        </header>

        <p className="mb-4 text-xs text-[#687268]">
          {live ? 'بيتحدّث لوحده مع كل طلب جديد' : 'التحديث التلقائي مش شغال'}
        </p>

        {rows.length > 0 && (
          <section className="mb-5 rounded-2xl border border-[#e8e0d2] bg-white p-4">
            <div className="flex items-center justify-between gap-3">
              <p className="font-bold">كل المحلات وإيميلاتها</p>
              <span className="text-xs text-[#687268]">{count(rows.length)} محل</span>
            </div>
            <ul className="mt-2 divide-y divide-[#f0ece2]">
              {rows.map((row) => (
                <li key={row.shop_id} className="flex items-center justify-between gap-3 py-2.5">
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-bold">{row.name_ar}</span>
                    <span className="mt-0.5 block truncate text-[11px] text-[#687268]" dir="ltr">
                      {row.owner_emails || 'مفيش إيميل لصاحب المحل'}
                    </span>
                  </span>
                  {row.owner_emails && (
                    <button
                      type="button"
                      onClick={() => void copy(row.owner_emails as string, 'owner-' + row.shop_id)}
                      className="shrink-0 rounded-full border border-[#e5ded1] px-3 py-1.5 text-[11px] font-bold text-[#2f805e]"
                    >
                      {copied === 'owner-' + row.shop_id ? 'اتنسخ' : 'نسخ الإيميل'}
                    </button>
                  )}
                </li>
              ))}
            </ul>
          </section>
        )}

        {me && (
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#e8e0d2] bg-white px-4 py-3">
            <div className="min-w-0">
              <p className="text-[11px] text-[#687268]">حسابك انت</p>
              <p dir="ltr" className="truncate text-sm">{me}</p>
            </div>
            <button
              type="button"
              disabled={resetting === me}
              onClick={() => void newPassword(me)}
              className="rounded-full border border-[#e5ded1] px-3 py-1.5 text-[11px] font-bold text-[#2f805e] disabled:opacity-50"
            >
              كلمة مرور جديدة
            </button>
          </div>
        )}

        {reset && (
          <div className="mb-4 rounded-2xl border border-[#cfe3d8] bg-[#f1f7f3] px-4 py-3">
            <p className="mb-1 text-xs font-bold text-[#20352a]">كلمة المرور الجديدة لـ {reset.email}</p>
            <div className="flex items-center gap-2">
              <code dir="ltr" className="min-w-0 flex-1 truncate rounded-lg border border-[#cfe3d8] bg-white px-2 py-1.5 text-xs">
                {reset.password}
              </code>
              <button
                type="button"
                onClick={() => void copy(reset.password, 'new-pass')}
                className="rounded-lg border border-[#cfe3d8] bg-white px-2 py-1.5 text-[11px] font-bold text-[#2f805e]"
              >
                {copied === 'new-pass' ? 'اتنسخ' : 'انسخ'}
              </button>
            </div>
            <p className="mt-2 text-[11px] text-[#687268]">{reset.password_notice}</p>
            {reset.sessions_warning && <p className="mt-1 text-[11px] text-[#9b2c2c]">{reset.sessions_warning}</p>}
            <button type="button" onClick={() => setReset(null)} className="mt-2 text-[11px] font-bold text-[#2f805e]">
              تمام، قفلتها
            </button>
          </div>
        )}

        {deleted && (
          <div className="mb-4 rounded-2xl border border-[#cfe3d8] bg-[#f1f7f3] px-4 py-3">
            <p className="text-sm font-bold text-[#20352a]">{deleted}</p>
            <button type="button" onClick={() => setDeleted(null)} className="mt-1 text-[11px] font-bold text-[#2f805e]">تمام</button>
          </div>
        )}

        {error && <p className="mb-4 rounded-xl bg-[#fdecec] px-4 py-3 text-sm text-[#9b2c2c]">{error}</p>}

        <div className="grid gap-4 sm:grid-cols-2">
          {rows.map((row) => {
            const menuUrl = `${origin}/s/${row.shop_id}`
            return (
              <article key={row.shop_id} className="rounded-[24px] border border-[#e8e0d2] bg-white p-5 shadow-sm">
                <div className="mb-3 flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h2 className="truncate font-display text-lg font-bold">{row.name_ar}</h2>
                    <p dir="ltr" className="truncate text-xs text-[#8a9187]">{row.name_en} · {row.shop_id}</p>
                  </div>
                  <div className="shrink-0 rounded-2xl border border-[#e8e0d2] p-1.5">
                    <QRCodeSVG value={menuUrl} size={64} />
                  </div>
                </div>

                <dl className="mb-3 grid grid-cols-3 gap-2 text-center">
                  <div className="rounded-xl bg-[#f5f0e4] px-2 py-2">
                    <dt className="text-[10px] text-[#687268]">طلبات النهارده</dt>
                    <dd className="font-display text-lg">{count(row.orders_today)}</dd>
                  </div>
                  <div className="rounded-xl bg-[#f5f0e4] px-2 py-2">
                    <dt className="text-[10px] text-[#687268]">إجمالي النهارده</dt>
                    <dd className="font-display text-sm">{money(row.revenue_today)}</dd>
                  </div>
                  <div className="rounded-xl bg-[#f5f0e4] px-2 py-2">
                    <dt className="text-[10px] text-[#687268]">آخر طلب</dt>
                    <dd className="font-display text-sm">{lastOrderLabel(row.last_order_at)}</dd>
                  </div>
                </dl>

                <p className="mb-1 text-[11px] text-[#687268]">إيميل صاحب المحل</p>
                <div className="mb-3 flex items-center gap-2">
                  <span dir="ltr" className="min-w-0 flex-1 truncate rounded-lg border border-[#e5ded1] px-2 py-1.5 text-xs">
                    {row.owner_emails ?? 'مفيش صاحب محل مسجّل'}
                  </span>
                  {row.owner_emails && (
                    <button
                      type="button"
                      onClick={() => void copy(row.owner_emails as string, `mail-${row.shop_id}`)}
                      className="rounded-lg border border-[#e5ded1] px-2 py-1.5 text-[11px] font-bold text-[#2f805e]"
                    >
                      {copied === `mail-${row.shop_id}` ? 'اتنسخ' : 'نسخ'}
                    </button>
                  )}
                </div>

                <p className="mb-2 text-[11px] text-[#687268]">
                  {count(row.staff_count)} حساب · {count(row.catalog_count)} صف سعر
                </p>

                <div className="mb-3 flex flex-wrap gap-2">
                  {(row.owner_emails ?? '').split(',').map((e) => e.trim()).filter(Boolean).map((email) => (
                    <button
                      key={email}
                      type="button"
                      disabled={resetting === email}
                      onClick={() => void newPassword(email)}
                      className="rounded-full border border-[#e5ded1] px-3 py-1.5 text-[11px] font-bold text-[#2f805e] disabled:opacity-50"
                    >
                      كلمة مرور جديدة
                    </button>
                  ))}
                </div>

                <div className="mt-3 flex flex-wrap gap-2">
                  <a href={menuUrl} target="_blank" rel="noreferrer" className="rounded-full border border-[#e5ded1] px-3 py-1.5 text-[11px] font-bold text-[#2f805e]">
                    المنيو
                  </a>
                  <button
                    type="button"
                    onClick={() => void copy(menuUrl, `link-${row.shop_id}`)}
                    className="inline-flex items-center gap-1 rounded-full border border-[#e5ded1] px-3 py-1.5 text-[11px] font-bold text-[#2f805e]"
                  >
                    <Copy className="h-3 w-3" aria-hidden="true" />
                    {copied === `link-${row.shop_id}` ? 'اتنسخ' : 'نسخ رابط المنيو'}
                  </button>
                  <button
                    type="button"
                    onClick={() => void share(menuUrl, row.name_ar, `link-${row.shop_id}`)}
                    className="inline-flex items-center gap-1 rounded-full border border-[#e5ded1] px-3 py-1.5 text-[11px] font-bold text-[#2f805e]"
                  >
                    <Share2 className="h-3 w-3" aria-hidden="true" />
                    إرسال المنيو
                  </button>
                  <a href={`${origin}/s/${row.shop_id}/barista/login`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 rounded-full border border-[#e5ded1] px-3 py-1.5 text-[11px] font-bold text-[#2f805e]">
                    <ExternalLink className="h-3 w-3" aria-hidden="true" />
                    دخول الباريستا
                  </a>
                  <button
                    type="button"
                    onClick={() => setDeleteTarget(row)}
                    className="inline-flex items-center gap-1 rounded-full border border-[#f0c9c9] px-3 py-1.5 text-[11px] font-bold text-[#9b2c2c]"
                  >
                    <Trash2 className="h-3 w-3" aria-hidden="true" />
                    حذف المحل
                  </button>
                </div>
              </article>
            )
          })}
        </div>

        <div className="mt-6">
          <Link to="/shops/new" className="inline-block rounded-full bg-[#2f805e] px-5 py-2.5 text-sm font-bold text-white">
            إضافة محل جديد
          </Link>
        </div>
      </div>

      {deleteTarget && (
        <DeleteShopDialog
          shop={deleteTarget}
          onClose={() => setDeleteTarget(null)}
          onDeleted={(result: ShopDeleteResult) => {
            setDeleteTarget(null)
            setDeleted(
              `اتحذف «${result.name_ar}»: ${count(result.deleted_products)} منتج، ${count(result.deleted_categories)} فئة، ` +
              `${count(result.deleted_addons)} إضافة، ${count(result.deleted_staff)} حساب، ${count(result.deleted_orders)} طلب.`,
            )
            void load()
          }}
        />
      )}
    </div>
  )
}
