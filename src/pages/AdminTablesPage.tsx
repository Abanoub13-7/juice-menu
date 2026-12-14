import { useOnlineRefresh } from '../hooks/useOnlineRefresh'
import { useCallback, useEffect, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { Download, QrCode } from 'lucide-react'
import TableCountDialog from '../components/TableCountDialog'
import TableStateDialog from '../components/TableStateDialog'
import { getBaristaSession, lastUserId } from '../lib/baristaAuth'
import OfflineBanner from '../components/OfflineBanner'
import { loadAdminSnapshot, preloadAdminSnapshot, useAdminCopy } from '../lib/adminCache'
import { looksOffline, useAdminQueue } from '../lib/adminQueue'
import { savedShopAccess, shopAccessWithin, type ShopRole } from '../lib/staff'
import { useShop, useShopPath } from '../context/ShopContext'
import StaffNav from '../components/StaffNav'
import { CONSOLE_PAGE, ConsoleGlow, ConsoleStyle, PageHeader } from '../components/console'
import ConsoleSectionNav from '../components/ConsoleSectionNav'
import { isSupabaseConfigured } from '../lib/supabase'
import { closeTable, listTableTokens, listTables, setTableCount, staffOpenTable, tableCountPreview, tableLimit, TableError, type ShopTable } from '../lib/tables'
import { downloadTableSheet } from '../lib/tableSheet'
import AccessDeniedOrOffline from '../components/AccessDeniedOrOffline'

/**
 * /s/<slug>/admin/tables: how many tables the shop has, which of them are open
 * right now, and the sheet of cards to print and stick on them.
 *
 * The count is the only thing the owner sets. The cards come out of the same
 * numbers, so a shop that adds a table reprints one sheet, not a new system.
 */
/** What the tables screen saves: the tables, their QR tokens and the access it opened under. */
type TablesCopy = { tables: ShopTable[]; tokens: Record<string, string>; role: ShopRole | null; canManage: boolean }

export default function AdminTablesPage() {
  const location = useLocation()
  const shop = useShop()
  const p = useShopPath()
  const navigate = useNavigate()
  // The phone's own copy first: the role it last got for this shop and the tables it last
  // read. Nothing on this first paint waits for a session, so the screen opens on his shop
  // instead of a splash while the network makes up its mind.
  const seedUser = lastUserId()
  const seedCopy = seedUser ? loadAdminSnapshot<TablesCopy>('tables', shop.id, seedUser) : null
  const seedAccess = savedShopAccess(shop.id)
  const [checking, setChecking] = useState(!seedCopy && !seedAccess)
  const [role, setRole] = useState<ShopRole | null>(seedAccess?.role ?? seedCopy?.data.role ?? null)
  const [canManage, setCanManage] = useState(
    Boolean(seedAccess?.canManage) || Boolean(seedCopy?.data.canManage),
  )
  const [tables, setTables] = useState<ShopTable[]>(seedCopy?.data.tables ?? [])
  /** Each table's own code token, so the printed card carries the token and not the number. */
  const [tokens, setTokens] = useState<Record<string, string>>(seedCopy?.data.tokens ?? {})
  const [count, setCount] = useState('')
  /** The platform's ceiling on this shop, or null when it has set none. */
  const [limit, setLimit] = useState<number | null>(null)
  const [loading, setLoading] = useState(!seedCopy)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [confirming, setConfirming] = useState<{ table: number; mode: 'open' | 'close' } | null>(null)
  // A lower count deletes tables and their codes, so it asks first and names them.
  const [countConfirm, setCountConfirm] = useState<{ count: number; remove: number[]; kept: number[] } | null>(null)
  const [userId, setUserId] = useState<string | null>(seedUser)
  // The tables this phone last read, so the page opens on them with no connection.
  const copy = useAdminCopy<TablesCopy>('tables', shop.id, userId)
  // A table count that could not reach the database waits on the phone.
  const queue = useAdminQueue(shop.id, userId)

  // IndexedDB holds the whole copy; reading it is local and costs milliseconds.
  useEffect(() => {
    if (seedCopy || !seedUser) return
    let cancelled = false
    void preloadAdminSnapshot('tables', shop.id, seedUser).then(() => {
      if (cancelled) return
      const copy = loadAdminSnapshot<TablesCopy>('tables', shop.id, seedUser)
      if (!copy) return
      setTables(copy.data.tables)
      setTokens(copy.data.tokens)
      setRole((current) => current ?? copy.data.role)
      setCanManage((current) => current || copy.data.canManage)
      setChecking(false)
      setLoading(false)
    })
    return () => { cancelled = true }
  }, [seedCopy, seedUser, shop.id])

  const refresh = useCallback(async () => {
    setLoading(true)
    try {
      const rows = await listTables(shop.id)
      setTables(rows)
      const ceiling = await tableLimit(shop.id).catch(() => null)
      setLimit(ceiling)
      const tokenRows = await listTableTokens(shop.id)
      setTokens(Object.fromEntries(tokenRows.map((row) => [String(row.table_number), row.access_token])))
      setCount((current) => (current === '' ? String(rows.length) : current))
      setError(null)
      copy.save({ tables: rows, tokens: Object.fromEntries(tokenRows.map((row) => [String(row.table_number), row.access_token])), role, canManage: true })
    } catch (err) {
      // The last tables this phone saw, with the time they were read.
      const saved = copy.restore()
      if (saved) {
        setTables(saved.tables)
        setTokens(saved.tokens)
        setError(null)
      } else {
        setError(err instanceof TableError ? err.userMessage : 'تعذر تحميل الطاولات')
      }
    } finally {
      setLoading(false)
    }
  }, [copy.restore, copy.save, role, shop.id])

  // A dropped connection refreshes itself the moment it is back.
  useOnlineRefresh(() => { void refresh() })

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
        navigate('/login', { replace: true, state: { from: location.pathname } })
        return
      }
      const access = await shopAccessWithin(shop.id).catch(() => null)
      if (cancelled) return
      const saved = access?.canManage ? null : loadAdminSnapshot<TablesCopy>('tables', shop.id, session.user.id)
      const mayManage = Boolean(access?.canManage) || Boolean(saved?.data.canManage)
      // A platform admin manages every shop, so it gets the owner view here too.
      const effective: ShopRole | null = access?.role ?? saved?.data.role ?? (access?.platformAdmin ? 'owner' : null)
      setUserId(session.user.id)
      setRole(effective)
      setChecking(false)
      setCanManage(mayManage)
      if (mayManage) await refresh()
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
    // The platform's ceiling, said the same way the server would say it.
    if (limit !== null && parsed > limit) {
      setError(`الحد الأقصى اللي حددته المنصة ${limit} طاولات`)
      return
    }
    // Offline, the page cannot ask which tables a lower count would delete, so it
    // does not queue one: lowering waits for a connection.
    if (navigator.onLine === false && parsed < tables.length) {
      setError('عشان تقلل عدد الطاولات لازم تكون متصل بالنت')
      return
    }
    // Nothing to lose: saving the same or a bigger count only adds tables.
    if (navigator.onLine !== false) {
      try {
        const preview = await tableCountPreview(parsed, shop.id)
        if (preview.remove.length > 0) {
          setCountConfirm({ count: parsed, remove: preview.remove, kept: preview.kept })
          return
        }
      } catch (err) {
        setError(err instanceof TableError ? err.userMessage : 'تعذر التحقق من الطاولات')
        return
      }
    }
    await saveCount(parsed, [])
  }

  async function saveCount(parsed: number, remove: number[]) {
    setBusy(true)
    setError(null)
    setNotice(null)
    // A table count is never queued for replay: it can delete tables, and a save that
    // lands an hour later would delete ones the owner was never shown.
    if (navigator.onLine === false) {
      setError('محتاج نت عشان تحفظ عدد الطاولات. جرّب تاني وأنت متصل.')
      setBusy(false)
      return
    }
    try {
      const result = await setTableCount(parsed, shop.id, remove)
      await refresh()
      setNotice(result.removed > 0 ? `تم حفظ ${result.count} طاولة، واتشال ${result.removed}` : `تم حفظ ${result.count} طاولة`)
    } catch (err) {
      setError(
        looksOffline(err)
          ? 'الشبكة قطعت قبل ما الحفظ يتم. جرّب تاني وأنت متصل.'
          : err instanceof TableError
            ? err.userMessage
            : 'تعذر حفظ عدد الطاولات',
      )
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
    setNotice(null)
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
      setNotice(`ورقة الطاولات نزلت (${tables.length} طاولة). لو مالقيتها، شوف تنزيلات المتصفح.`)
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

  // Nothing of the console is drawn before the role is known: the sidebar used to appear
  // for a moment and then be replaced by the refusal, which told a barista he had seen a
  // screen he is not allowed to see.
  if (checking) return <div dir="rtl" className="min-h-screen bg-[#07170f]"><p className="px-4 py-10 text-center text-sm font-bold text-white/60">جارٍ التحقق…</p></div>

  const manager = canManage

  // The route refuses the role, not only the drawer: a barista who types this address
  // gets the same answer as one who never sees the link.
  if (!manager) {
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
    <div dir="rtl" className={`${CONSOLE_PAGE} pf-console`}>
      <ConsoleStyle />
      <ConsoleGlow />
      <StaffNav admin role={role} shell />
      <div className="relative z-10 mx-auto w-full max-w-3xl lg:max-w-5xl xl:max-w-6xl pt-4">
        {copy.offline && (
          <OfflineBanner
            offline
            savedAt={copy.savedAt}
            pending={queue.pending}
            failed={queue.failed}
            syncing={queue.syncing}
            keptLabel="تعديلات"
            onSync={() => { void queue.sync().then((result) => { if (result && result.sent > 0) void refresh() }) }}
            onDropFailed={() => undefined}
          />
        )}
        <PageHeader brand={{ color: shop.brand_color, logo: shop.logo_url, name: shop.name_ar }} title="الطاولات" subtitle="كل طاولة ليها كود. العميل يمسحه، يطلب، والطلب يوصلك برقم الطاولة." />
        {/* The strip lists the manager sections. A barista who opens this address is
            shown the refusal and his own way back, not a row of doors that all refuse him. */}
        {manager && <ConsoleSectionNav current="tables" />}

        {!manager && (
          <AccessDeniedOrOffline shopId={shop.id} />
        )}

        {manager && (
          <>
            <section className="mt-5 rounded-[22px] border border-white/10 bg-white/[0.045] p-4 shadow-sm">
              <label htmlFor="table-count" className="block text-[13px] font-extrabold text-white">عدد الطاولات</label>
              {limit !== null && (
                <p className="mt-1 text-[11.5px] font-bold text-white/50">الحد الأقصى اللي حددته المنصة {limit} طاولة</p>
              )}
              <div className="mt-2 flex items-stretch gap-2">
                <input
                  id="table-count"
                  type="number"
                  inputMode="numeric"
                  min={0}
                  max={limit ?? 200}
                  value={count}
                  onChange={(event) => setCount(event.target.value)}
                  className="h-11 w-24 rounded-xl border border-white/10 bg-[#07170f] px-3 text-center text-base font-bold text-white outline-none focus:border-brand"
                />
                <button
                  type="button"
                  onClick={() => void handleSaveCount()}
                  disabled={busy}
                  className="h-11 flex-1 rounded-xl bg-[#8ee035] px-4 text-sm font-extrabold text-[#07170f] active:scale-[0.99] disabled:opacity-50"
                >
                  حفظ العدد
                </button>
              </div>
              <p className="mt-2 text-[12px] leading-5 text-white/50">لو قللت العدد، الطاولات اللي فيها ناس دلوقتي مش بتتحذف.</p>

              <button
                type="button"
                onClick={() => void handlePrint()}
                disabled={busy || tables.length === 0}
                className="mt-3 flex h-11 w-full items-center justify-center gap-2 rounded-xl border border-brand/40 bg-[#8ee035]/15 text-sm font-extrabold text-[#b9ef7a] active:scale-[0.99] disabled:opacity-50"
              >
                {busy ? <span className="h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent" aria-hidden="true" /> : <Download className="h-4 w-4" aria-hidden="true" />}
                {busy ? 'بنجهّز الورقة...' : 'تحميل ورقة الطاولات PDF'}
              </button>
              <p className="mt-2 flex items-center gap-1.5 text-[12px] leading-5 text-white/50">
                <QrCode className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                ورقة A4، كل طاولة في صفحة لوحدها: اسم المحل ورقم الطاولة والكود. اطبعها والصق كل واحدة على طاولتها.
              </p>

              {error && <p className="mt-3 rounded-xl bg-clay-500/15 px-3 py-2 text-[12.5px] font-bold text-[#ff9f1c]">{error}</p>}
              {notice && <p className="mt-3 rounded-xl bg-[#8ee035]/15 px-3 py-2 text-[12.5px] font-bold text-[#b9ef7a]">{notice}</p>}
            </section>

            <section className="mt-4">
              <div className="mb-2 flex items-center justify-between">
                <h2 className="text-sm font-extrabold text-white">الطاولات</h2>
                <span className="text-[12px] text-white/50">{tables.length}</span>
              </div>
              {loading ? (
                <p className="py-6 text-center text-sm text-white/50">جارٍ التحميل…</p>
              ) : tables.length === 0 ? (
                <p className="rounded-2xl border border-white/10 bg-white/[0.045] px-4 py-6 text-center text-sm text-white/50">لسه مفيش طاولات. اكتب العدد واحفظ.</p>
              ) : (
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
                  {tables.map((table) => {
                    const open = Boolean(table.session_id)
                    return (
                      <div key={table.table_number} className={`rounded-2xl border px-3 py-2.5 ${open ? 'border-brand/40 bg-[#8ee035]/15' : 'border-white/10 bg-white/[0.045]'}`}>
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[13px] font-extrabold text-white">طاولة {table.table_number}</span>
                          <button
                            type="button"
                            onClick={() => setConfirming({ table: table.table_number, mode: open ? 'close' : 'open' })}
                            disabled={busy}
                            aria-label={`${open ? 'إغلاق' : 'فتح'} طاولة ${table.table_number}`}
                            className={`flex min-h-11 shrink-0 items-center rounded-full border px-3.5 text-[12px] font-extrabold active:scale-95 disabled:opacity-50 ${open ? 'border-[#ff9f1c]/40 text-[#ff9f1c]' : 'border-[#2f805e]/40 text-[#b9ef7a]'}`}
                          >
                            {open ? 'إغلاق الطاولة' : 'فتح الطاولة'}
                          </button>
                        </div>
                        <p className={`mt-1 text-[11px] font-bold ${open ? 'text-[#b9ef7a]' : 'text-white/50'}`}>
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

      {countConfirm && (
        <TableCountDialog
          count={countConfirm.count}
          remove={countConfirm.remove}
          kept={countConfirm.kept}
          busy={busy}
          onCancel={() => setCountConfirm(null)}
          onConfirm={() => {
            const target = countConfirm.count
            const remove = countConfirm.remove
            setCountConfirm(null)
            void saveCount(target, remove)
          }}
        />
      )}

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
