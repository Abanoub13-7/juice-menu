import { useCallback, useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Download, QrCode } from 'lucide-react'
import TableStateDialog from '../components/TableStateDialog'
import { getBaristaSession } from '../lib/baristaAuth'
import { shopAccess, type ShopRole } from '../lib/staff'
import { useShop, useShopPath } from '../context/ShopContext'
import StaffNav from '../components/StaffNav'
import { isSupabaseConfigured } from '../lib/supabase'
import { closeTable, listTableTokens, listTables, setTableCount, staffOpenTable, TableError, type ShopTable } from '../lib/tables'
import { downloadTableSheet } from '../lib/tableSheet'

/**
 * /s/<slug>/admin/tables: how many tables the shop has, which of them are open
 * right now, and the sheet of cards to print and stick on them.
 *
 * The count is the only thing the owner sets. The cards come out of the same
 * numbers, so a shop that adds a table reprints one sheet, not a new system.
 */
export default function AdminTablesPage() {
  const shop = useShop()
  const p = useShopPath()
  const navigate = useNavigate()
  const [checking, setChecking] = useState(true)
  const [role, setRole] = useState<ShopRole | null>(null)
  const [tables, setTables] = useState<ShopTable[]>([])
  /** Each table's own code token, so the printed card carries the token and not the number. */
  const [tokens, setTokens] = useState<Record<string, string>>({})
  const [count, setCount] = useState('')
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [confirming, setConfirming] = useState<{ table: number; mode: 'open' | 'close' } | null>(null)

  const refresh = useCallback(async () => {
    setLoading(true)
    try {
      const rows = await listTables(shop.id)
      setTables(rows)
      const tokenRows = await listTableTokens(shop.id)
      setTokens(Object.fromEntries(tokenRows.map((row) => [String(row.table_number), row.access_token])))
      setCount((current) => (current === '' ? String(rows.length) : current))
      setError(null)
    } catch (err) {
      setError(err instanceof TableError ? err.userMessage : 'تعذر تحميل الطاولات')
    } finally {
      setLoading(false)
    }
  }, [shop.id])

  useEffect(() => {
    let cancelled = false
    async function evaluate() {
      if (!isSupabaseConfigured) {
        setChecking(false)
        setLoading(false)
        return
      }
      const session = await getBaristaSession()
      if (!session) {
        navigate(p('barista/login'), { replace: true })
        return
      }
      const access = await shopAccess(shop.id)
      if (cancelled) return
      // A platform admin manages every shop, so it gets the owner view here too.
      const effective: ShopRole | null = access.role ?? (access.platformAdmin ? 'owner' : null)
      setRole(effective)
      setChecking(false)
      if (effective === 'owner' || effective === 'admin') await refresh()
      else setLoading(false)
    }
    void evaluate()
    return () => { cancelled = true }
  }, [navigate, p, refresh, shop.id])

  async function handleSaveCount() {
    const parsed = Number.parseInt(count, 10)
    if (!Number.isFinite(parsed) || parsed < 0 || parsed > 200) {
      setError('اكتب عدد من 0 إلى 200')
      return
    }
    setBusy(true)
    setError(null)
    setNotice(null)
    try {
      const result = await setTableCount(parsed, shop.id)
      await refresh()
      setNotice(result.removed > 0 ? `تم حفظ ${result.count} طاولة، واتشال ${result.removed}` : `تم حفظ ${result.count} طاولة`)
    } catch (err) {
      setError(err instanceof TableError ? err.userMessage : 'تعذر حفظ عدد الطاولات')
    } finally {
      setBusy(false)
    }
  }

  async function handlePrint() {
    if (tables.length === 0) {
      setError('اعمل الطاولات الأول')
      return
    }
    setBusy(true)
    setError(null)
    try {
      await downloadTableSheet({
        slug: shop.id,
        shopNameAr: shop.name_ar,
        shopNameEn: shop.name_en,
        brandColor: shop.brand_color,
        logoUrl: shop.logo_url,
        tables: tables.map((table) => table.table_number),
        tokens,
      })
    } catch {
      setError('تعذر تجهيز ورقة الطاولات')
    } finally {
      setBusy(false)
    }
  }

  async function handleToggle(tableNumber: number, mode: 'open' | 'close') {
    setConfirming(null)
    setBusy(true)
    setError(null)
    setNotice(null)
    try {
      if (mode === 'open') {
        await staffOpenTable(tableNumber, shop.id)
        setNotice(`اتفتحت طاولة ${tableNumber}`)
      } else {
        await closeTable(tableNumber, shop.id)
        setNotice(`اتقفلت طاولة ${tableNumber}`)
      }
      await refresh()
    } catch (err) {
      setError(err instanceof TableError ? err.userMessage : 'تعذر تحديث الطاولة')
    } finally {
      setBusy(false)
    }
  }

  if (checking) return <div className="min-h-screen bg-paper"><StaffNav /><p className="px-4 py-10 text-center text-sm font-bold text-muted">جارٍ التحقق…</p></div>

  const manager = role === 'owner' || role === 'admin'

  return (
    <div className="min-h-screen bg-paper pb-16">
      <StaffNav />
      <div className="mx-auto w-full max-w-3xl px-4 pt-5 sm:px-6">
        <h1 className="font-display text-2xl font-bold text-ink">الطاولات</h1>
        <p className="mt-1 text-[13px] leading-6 text-muted-50">كل طاولة ليها كود. العميل يمسحه، يطلب، والطلب يوصلك برقم الطاولة.</p>

        {!manager && (
          <p className="mt-5 rounded-2xl border border-line bg-white px-4 py-3 text-sm font-bold text-muted-50">الشاشة دي لصاحب المحل أو المدير.</p>
        )}

        {manager && (
          <>
            <section className="mt-5 rounded-[22px] border border-line bg-white p-4 shadow-sm">
              <label htmlFor="table-count" className="block text-[13px] font-extrabold text-ink">عدد الطاولات</label>
              <div className="mt-2 flex items-stretch gap-2">
                <input
                  id="table-count"
                  type="number"
                  inputMode="numeric"
                  min={0}
                  max={200}
                  value={count}
                  onChange={(event) => setCount(event.target.value)}
                  className="h-11 w-24 rounded-xl border border-line bg-paper px-3 text-center text-base font-bold text-ink outline-none focus:border-brand"
                />
                <button
                  type="button"
                  onClick={() => void handleSaveCount()}
                  disabled={busy}
                  className="h-11 flex-1 rounded-xl bg-brand px-4 text-sm font-extrabold text-on-brand active:scale-[0.99] disabled:opacity-50"
                >
                  حفظ العدد
                </button>
              </div>
              <p className="mt-2 text-[12px] leading-5 text-muted-50">لو قللت العدد، الطاولات اللي فيها ناس دلوقتي مش بتتحذف.</p>

              <button
                type="button"
                onClick={() => void handlePrint()}
                disabled={busy || tables.length === 0}
                className="mt-3 flex h-11 w-full items-center justify-center gap-2 rounded-xl border border-brand/40 bg-brand-94b text-sm font-extrabold text-brand-strong active:scale-[0.99] disabled:opacity-50"
              >
                <Download className="h-4 w-4" aria-hidden="true" />
                تحميل ورقة الطاولات PDF
              </button>
              <p className="mt-2 flex items-center gap-1.5 text-[12px] leading-5 text-muted-50">
                <QrCode className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                ورقة A4، كل طاولة في صفحة لوحدها: اسم المحل ورقم الطاولة والكود. اطبعها والصق كل واحدة على طاولتها.
              </p>

              {error && <p className="mt-3 rounded-xl bg-clay-500/15 px-3 py-2 text-[12.5px] font-bold text-clay-500">{error}</p>}
              {notice && <p className="mt-3 rounded-xl bg-brand-94b px-3 py-2 text-[12.5px] font-bold text-brand-strong">{notice}</p>}
            </section>

            <section className="mt-4">
              <div className="mb-2 flex items-center justify-between">
                <h2 className="text-sm font-extrabold text-ink">الطاولات</h2>
                <span className="text-[12px] text-muted-50">{tables.length}</span>
              </div>
              {loading ? (
                <p className="py-6 text-center text-sm text-muted-50">جارٍ التحميل…</p>
              ) : tables.length === 0 ? (
                <p className="rounded-2xl border border-line bg-white px-4 py-6 text-center text-sm text-muted-50">لسه مفيش طاولات. اكتب العدد واحفظ.</p>
              ) : (
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                  {tables.map((table) => {
                    const open = Boolean(table.session_id)
                    return (
                      <div key={table.table_number} className={`rounded-2xl border px-3 py-2.5 ${open ? 'border-brand/40 bg-brand-94b' : 'border-line bg-white'}`}>
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[13px] font-extrabold text-ink">طاولة {table.table_number}</span>
                          <button
                            type="button"
                            onClick={() => setConfirming({ table: table.table_number, mode: open ? 'close' : 'open' })}
                            disabled={busy}
                            aria-label={`${open ? 'إغلاق' : 'فتح'} طاولة ${table.table_number}`}
                            className={`shrink-0 rounded-full border px-2 py-0.5 text-[11px] font-extrabold active:scale-95 disabled:opacity-50 ${open ? 'border-clay-500/40 text-clay-500' : 'border-brand/40 text-brand-strong'}`}
                          >
                            {open ? 'إغلاق الطاولة' : 'فتح الطاولة'}
                          </button>
                        </div>
                        <p className={`mt-1 text-[11px] font-bold ${open ? 'text-brand-strong' : 'text-muted-50'}`}>
                          {open ? `مفتوحة · ${table.orders_count} طلب` : 'مقفولة'}
                        </p>
                      </div>
                    )
                  })}
                </div>
              )}
            </section>
          </>
        )}
      </div>

      {confirming && (
        <TableStateDialog
          tableNumber={confirming.table}
          mode={confirming.mode}
          busy={busy}
          onCancel={() => setConfirming(null)}
          onConfirm={() => void handleToggle(confirming.table, confirming.mode)}
        />
      )}
    </div>
  )
}
