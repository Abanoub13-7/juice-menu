import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { CheckCircle2, ChevronDown, ListFilter, RefreshCw } from 'lucide-react'
import { OrderError } from '../lib/orders'
import { isValidDateString, listOrdersForDay, todayInBusinessZone } from '../lib/dailyReport'
import type { OrderStatus, OrderWithItems } from '../types/order'
import { ORDER_STATUS_LABELS_AR, ORDER_STATUS_SEQUENCE } from '../types/order'
import { isOrderSettled } from '../lib/settlement'
import StatusBadge from './StatusBadge'
import { formatMoney, formatOrderTime, formatPlainNumber } from '../utils/format'

/** Read-only daily order report. Never creates, updates, deletes or advances an order. */

const toCents = (value: number) => Math.round(Number(value) * 100)
type OrderFilter = 'all' | 'new' | 'completed'

function formatLongDate(dateStr: string): string {
  const [year, month, day] = dateStr.split('-').map(Number)
  return new Intl.DateTimeFormat('ar-EG-u-nu-latn', { dateStyle: 'full', timeZone: 'UTC' }).format(new Date(Date.UTC(year, month - 1, day, 12)))
}

export default function DailyOrderReport({ onClose }: { onClose: () => void }) {
  const today = todayInBusinessZone()
  const [date, setDate] = useState(today)
  const [orders, setOrders] = useState<OrderWithItems[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [expanded, setExpanded] = useState<Set<string>>(new Set())
  const [orderFilter, setOrderFilter] = useState<OrderFilter>('all')
  const requestId = useRef(0)

  const load = useCallback(async (target: string) => {
    if (!isValidDateString(target)) return
    const current = ++requestId.current
    setLoading(true)
    setError(null)
    try {
      const result = await listOrdersForDay(target)
      if (current !== requestId.current) return
      setOrders(result)
      setExpanded(new Set())
    } catch (err) {
      if (current !== requestId.current) return
      setOrders([])
      setError(err instanceof OrderError ? err.userMessage : 'تعذر تحميل التقرير')
    } finally {
      if (current === requestId.current) setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load(date)
  }, [date, load])

  const summary = useMemo(() => {
    const byStatus = new Map<OrderStatus, { count: number; cents: number }>()
    // Only finished orders are money. An order still in the kitchen or on the way is
    // counted separately, so the report never calls it earned before it is.
    let settledCents = 0
    let openCents = 0
    let settledCount = 0
    let openCount = 0
    for (const order of orders) {
      const orderCents = toCents(order.total_amount)
      const entry = byStatus.get(order.status) ?? { count: 0, cents: 0 }
      entry.count += 1
      entry.cents += orderCents
      byStatus.set(order.status, entry)
      if (isOrderSettled(order)) {
        settledCents += orderCents
        settledCount += 1
      } else if (order.status !== 'cancelled') {
        openCents += orderCents
        openCount += 1
      }
    }
    return { count: orders.length, settledTotal: settledCents / 100, openTotal: openCents / 100, settledCount, openCount, byStatus }
  }, [orders])

  const relation = date === today ? 'today' : date < today ? 'past' : 'future'
  const filteredOrders = useMemo(() => {
    if (orderFilter === 'new') return orders.filter((order) => order.status === 'new')
    if (orderFilter === 'completed') return orders.filter((order) => isOrderSettled(order))
    return orders
  }, [orders, orderFilter])
  const filterCounts = useMemo(() => ({
    all: orders.length,
    new: orders.filter((order) => order.status === 'new').length,
    completed: orders.filter((order) => isOrderSettled(order)).length,
  }), [orders])
  const filteredTotal = useMemo(() => filteredOrders.reduce((sum, order) => sum + toCents(order.total_amount), 0) / 100, [filteredOrders])
  const allExpanded = filteredOrders.length > 0 && filteredOrders.every((order) => expanded.has(order.id))

  function toggle(id: string) {
    setExpanded((current) => {
      const next = new Set(current)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  return (
    <section dir="rtl" className="rounded-2xl bg-paper p-4 text-ink sm:p-5" aria-label="تقرير الطلبات اليومي">
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="font-display text-xl font-bold">تقرير الطلبات اليومي</h2>
          <p className="mt-1 text-xs text-muted-50">للمراجعة فقط — لا يغيّر أي طلب. اليوم يبدأ وينتهي بتوقيت القاهرة.</p>
        </div>
        <button type="button" onClick={onClose} className="min-h-10 rounded-full border border-line-86 bg-white px-4 text-sm font-bold text-muted-35">
          العودة للطلبات
        </button>
      </div>

      <div className="mb-4 flex flex-wrap items-end gap-3 rounded-xl border border-line bg-white p-3">
        <label className="text-xs font-bold text-muted">
          تاريخ التقرير
          <input
            type="date"
            value={date}
            max={today}
            onChange={(event) => { if (isValidDateString(event.target.value)) setDate(event.target.value) }}
            className="mt-1 block min-h-10 rounded-xl border border-line-86 px-3 text-[16px] md:text-sm font-bold text-ink"
          />
        </label>
        {date !== today && (
          <button type="button" onClick={() => setDate(today)} className="min-h-10 rounded-full bg-brand px-4 text-xs font-bold text-white">
            اليوم الحالي
          </button>
        )}
        <button type="button" onClick={() => void load(date)} disabled={loading} className="inline-flex min-h-10 items-center gap-2 rounded-full border border-line-86 px-4 text-xs font-bold text-muted-35 disabled:opacity-50">
          <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" /> تحديث
        </button>
        <div className="min-w-[12rem] flex-1 text-sm">
          <p className="font-bold">{formatLongDate(date)}</p>
          <p className="mt-1 flex flex-wrap items-center gap-2 text-xs">
            <span className={`rounded-full px-2.5 py-1 font-bold ${relation === 'today' ? 'bg-brand-92 text-brand-strong' : 'bg-accent-93 text-accent-ink'}`}>
              {relation === 'today' ? 'اليوم الحالي' : relation === 'past' ? 'تاريخ سابق' : 'تاريخ مستقبلي'}
            </span>
            {relation !== 'today' && <span className="text-muted-50">اليوم الحالي: {formatLongDate(today)}</span>}
          </p>
        </div>
      </div>

      {error && (
        <div className="mb-4 flex items-center justify-between gap-3 rounded-xl bg-accent-95 px-4 py-3 text-sm font-bold text-accent-51" role="alert">
          <p>{error}</p>
          <button type="button" onClick={() => void load(date)} className="shrink-0 underline">إعادة المحاولة</button>
        </div>
      )}

      {loading ? (
        <p className="rounded-2xl border border-dashed border-line-83 bg-white px-4 py-12 text-center text-sm text-muted-50" role="status">جارِ تحميل طلبات اليوم...</p>
      ) : (
        !error && (
          <>
            <div className="mb-4 grid gap-3 sm:grid-cols-2">
              <div className="rounded-xl border border-line bg-white p-3">
                <p className="text-xs font-bold text-muted-50">طلبات خلصت</p>
                <p className="mt-1 font-display text-2xl font-bold">{formatPlainNumber(summary.settledCount)}</p>
                <p className="mt-1 text-[11px] text-muted-50">من {formatPlainNumber(summary.count)} طلب اتطلبوا في اليوم ده.</p>
              </div>
              <div className="rounded-xl border border-line bg-white p-3">
                <p className="text-xs font-bold text-muted-50">الإيراد المؤكد</p>
                <p className="mt-1 font-display text-2xl font-bold">{formatMoney(summary.settledTotal)}</p>
                <p className="mt-1 text-[11px] text-muted-50">
                  {formatPlainNumber(summary.settledCount)} طلب خلص فعلاً: اتسلّم للتوصيل، أو اتقفل للصالة.
                </p>
              </div>
              <div className="rounded-xl border border-line bg-white p-3">
                <p className="text-xs font-bold text-muted-50">لسه مش محسوب</p>
                <p className="mt-1 font-display text-2xl font-bold">{formatMoney(summary.openTotal)}</p>
                <p className="mt-1 text-[11px] text-muted-50">
                  {formatPlainNumber(summary.openCount)} طلب لسه في التحضير أو في الطريق — مش داخل الإيراد لحد ما يخلص.
                </p>
              </div>
            </div>

            {summary.count > 0 && (
              <div className="mb-4 flex flex-wrap gap-2 text-xs">
                {ORDER_STATUS_SEQUENCE.filter((status) => summary.byStatus.has(status)).map((status) => {
                  const entry = summary.byStatus.get(status)!
                  return (
                    <span key={status} className="inline-flex items-center gap-2 rounded-full border border-line bg-white px-3 py-1.5">
                      <StatusBadge status={status} />
                      <span className="font-bold">{formatPlainNumber(entry.count)} طلب</span>
                      <span className="text-muted-50">{formatMoney(entry.cents / 100)}</span>
                    </span>
                  )
                })}
                {Array.from(summary.byStatus.entries())
                  .filter(([status]) => !ORDER_STATUS_SEQUENCE.includes(status))
                  .map(([status, entry]) => (
                    <span key={String(status)} className="inline-flex items-center gap-2 rounded-full border border-line bg-white px-3 py-1.5">
                      <span className="font-bold">{ORDER_STATUS_LABELS_AR[status] ?? String(status)}</span>
                      <span className="font-bold">{formatPlainNumber(entry.count)} طلب</span>
                      <span className="text-muted-50">{formatMoney(entry.cents / 100)}</span>
                    </span>
                  ))}
              </div>
            )}

            {orders.length === 0 ? (
              <p className="rounded-2xl border border-dashed border-line-83 bg-white px-4 py-12 text-center text-sm text-muted-50">لا توجد طلبات في هذا اليوم</p>
            ) : (
              <>
                <section className="mb-3 rounded-2xl border border-line bg-white p-3 sm:p-4" aria-label="تصفية تفاصيل الطلبات">
                  <div className="mb-3 flex items-center gap-2 text-sm font-extrabold text-ink">
                    <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-brand-93 text-brand-strong">
                      <ListFilter className="h-4 w-4" aria-hidden="true" />
                    </span>
                    <div>
                      <p>تفاصيل الطلبات</p>
                      <p className="mt-0.5 text-[11px] font-normal text-muted-50">اختار الحالات التي تريد عرضها في الجدول</p>
                    </div>
                  </div>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-3" role="group" aria-label="فلتر حالة الطلب">
                    {([
                      { value: 'all', label: 'كل الطلبات', hint: 'عرض جميع الحالات', count: filterCounts.all },
                      { value: 'new', label: 'الطلبات الجديدة', hint: 'لم يبدأ تحضيرها بعد', count: filterCounts.new },
                      { value: 'completed', label: 'الطلبات المكتملة', hint: 'اتسلّمت أو اتقفلت', count: filterCounts.completed },
                    ] as const).map((option) => {
                      const active = orderFilter === option.value
                      return (
                        <button
                          key={option.value}
                          type="button"
                          onClick={() => setOrderFilter(option.value)}
                          aria-pressed={active}
                          className={`flex min-h-[4.25rem] items-center justify-between gap-3 rounded-xl border px-3 py-2.5 text-right transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 ${active ? 'border-brand bg-brand-94 text-brand-24 shadow-sm' : 'border-line bg-accent-98b text-muted-35 hover:border-brand-78 hover:bg-brand-98'}`}
                        >
                          <span className="flex min-w-0 items-center gap-2.5">
                            <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${active ? 'bg-brand text-white' : 'bg-paper-92b text-muted-50'}`}>
                              {active ? <CheckCircle2 className="h-4 w-4" aria-hidden="true" /> : <span className="h-2 w-2 rounded-full bg-current opacity-60" />}
                            </span>
                            <span className="min-w-0">
                              <span className="block text-xs font-extrabold sm:text-sm">{option.label}</span>
                              <span className={`mt-0.5 block text-[10px] sm:text-[11px] ${active ? 'text-brand-34' : 'text-muted-55b'}`}>{option.hint}</span>
                            </span>
                          </span>
                          <span className={`min-w-8 rounded-full px-2 py-1 text-center text-xs font-extrabold tabular-nums ${active ? 'bg-white text-brand-24' : 'bg-paper-92b text-muted'}`}>{formatPlainNumber(option.count)}</span>
                        </button>
                      )
                    })}
                  </div>
                </section>

                {filteredOrders.length === 0 ? (
                  <p className="rounded-2xl border border-dashed border-line-83 bg-white px-4 py-10 text-center text-sm text-muted-50">
                    لا توجد {orderFilter === 'new' ? 'طلبات جديدة' : 'طلبات مكتملة'} في هذا اليوم.
                    <button type="button" onClick={() => setOrderFilter('all')} className="mr-1 font-bold text-brand-strong underline underline-offset-2">عرض كل الطلبات</button>
                  </p>
                ) : (
                  <>
                    <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                      <p className="text-xs text-muted-50">عرض {formatPlainNumber(filteredOrders.length)} من أصل {formatPlainNumber(orders.length)} طلب</p>
                      <button
                        type="button"
                        onClick={() => setExpanded(allExpanded ? new Set() : new Set(filteredOrders.map((order) => order.id)))}
                        className="rounded-full px-2 py-1 text-xs font-bold text-brand-strong hover:bg-brand-94 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
                      >
                        {allExpanded ? 'طيّ كل التفاصيل' : 'عرض تفاصيل كل الطلبات'}
                      </button>
                    </div>
                    <div className="overflow-x-auto rounded-2xl border border-line bg-white">
                      <table className="w-full min-w-[34rem] text-right text-sm">
                        <thead className="bg-paper-97 text-xs text-muted">
                          <tr>
                            <th className="px-3 py-2.5 font-bold">الطلب</th>
                            <th className="px-3 py-2.5 font-bold">الوقت</th>
                            <th className="px-3 py-2.5 font-bold">الأصناف</th>
                            <th className="px-3 py-2.5 font-bold">الإجمالي</th>
                            <th className="px-3 py-2.5 font-bold">الحالة</th>
                          </tr>
                        </thead>
                        <tbody>
                          {filteredOrders.map((order) => {
                            const open = expanded.has(order.id)
                            const quantity = order.items.reduce((sum, item) => sum + item.quantity, 0)
                            return (
                              <Fragment key={order.id}>
                                <tr className="border-t border-paper-90 align-top">
                                  <td className="px-3 py-2.5">
                                    <button type="button" onClick={() => toggle(order.id)} aria-expanded={open} aria-label={`تفاصيل الطلب ${order.display_code}`} className="inline-flex items-center gap-1.5 font-mono text-xs font-bold">
                                      <ChevronDown className={`h-4 w-4 shrink-0 transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden="true" />
                                      <span dir="ltr">{order.display_code}</span>
                                    </button>
                                  </td>
                                  <td className="whitespace-nowrap px-3 py-2.5 text-xs">{formatOrderTime(order.created_at)}</td>
                                  <td className="px-3 py-2.5 text-xs">
                                    <p className="font-bold">{formatPlainNumber(order.items.length)} صنف · {formatPlainNumber(quantity)} قطعة</p>
                                    <p className="mt-0.5 line-clamp-2 text-muted-50">{order.items.map((item) => `${item.quantity}× ${item.product_name_snapshot} (${item.size})`).join('، ')}</p>
                                  </td>
                                  <td className="whitespace-nowrap px-3 py-2.5 font-bold">{formatMoney(Number(order.total_amount))}</td>
                                  <td className="px-3 py-2.5"><StatusBadge status={order.status} /></td>
                                </tr>
                                {open && (
                                  <tr className="bg-accent-99">
                                    <td colSpan={5} className="px-3 pb-3 pt-1">
                                      {order.items.length === 0 ? (
                                        <p className="text-xs text-muted-50">لا توجد عناصر متاحة لهذا الطلب</p>
                                      ) : (
                                        <div className="overflow-x-auto">
                                          <table className="w-full min-w-[26rem] text-right text-xs">
                                            <thead className="text-muted-50">
                                              <tr>
                                                <th className="py-1 font-bold">المنتج</th>
                                                <th className="py-1 font-bold">المقاس</th>
                                                <th className="py-1 font-bold">الكمية</th>
                                                <th className="py-1 font-bold">سعر الوحدة</th>
                                                <th className="py-1 font-bold">الإجمالي الفرعي</th>
                                              </tr>
                                            </thead>
                                            <tbody>
                                              {order.items.map((item) => (
                                                <Fragment key={item.id}>
                                                  <tr className="border-t border-paper-91">
                                                    <td className="py-1.5 font-bold [overflow-wrap:anywhere]">{item.product_name_snapshot}</td>
                                                    <td className="py-1.5">{item.size}</td>
                                                    <td className="py-1.5">{formatPlainNumber(item.quantity)}</td>
                                                    <td className="whitespace-nowrap py-1.5">{formatMoney(Number(item.unit_price) + Number(item.addons_total ?? 0))}</td>
                                                    <td className="whitespace-nowrap py-1.5 font-bold">{formatMoney(Number(item.subtotal))}</td>
                                                  </tr>
                                                  {item.addons?.length > 0 && (
                                                    <tr>
                                                      <td colSpan={5} className="pb-1.5 text-[11px] text-brand-strong [overflow-wrap:anywhere]">الإضافات: {item.addons.map((addon) => addon.name + ' (+' + addon.price + ' ج.م)').join('، ')}</td>
                                                    </tr>
                                                  )}
                                                  {item.notes && (
                                                    <tr>
                                                      <td colSpan={5} className="pb-1.5 text-[11px] text-accent-ink [overflow-wrap:anywhere]">ملاحظات: {item.notes}</td>
                                                    </tr>
                                                  )}
                                                </Fragment>
                                              ))}
                                            </tbody>
                                          </table>
                                        </div>
                                      )}
                                    </td>
                                  </tr>
                                )}
                              </Fragment>
                            )
                          })}
                        </tbody>
                        <tfoot className="border-t-2 border-line bg-paper-97 text-sm font-bold">
                          <tr>
                            <td className="px-3 py-3" colSpan={3}>إجمالي المعروض في الجدول ({formatPlainNumber(filteredOrders.length)} طلب) — مش الإيراد المؤكد</td>
                            <td className="whitespace-nowrap px-3 py-3">{formatMoney(filteredTotal)}</td>
                            <td />
                          </tr>
                        </tfoot>
                      </table>
                    </div>
                  </>
                )}
              </>
            )}
          </>
        )
      )}
    </section>
  )
}
