import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useShop, useShopPath } from '../context/ShopContext'
import ProofViewer, { type ProofToShow } from '../components/ProofViewer'
import { suspendedReceipts, suspendedReceiptImage, type SuspendedReceipt } from '../lib/subscriptionReceipts'

export default function SuspendedReceiptsPage() {
  const { id } = useShop()
  const p = useShopPath()
  const [rows, setRows] = useState<SuspendedReceipt[] | null>(null)
  const [code, setCode] = useState('')
  const [search, setSearch] = useState('')
  const [error, setError] = useState('')
  const [proof, setProof] = useState<ProofToShow | null>(null)
  useEffect(() => {
    let ignore = false
    setRows(null)
    setError('')
    void suspendedReceipts(id, search || undefined).then(data => { if (!ignore) setRows(data) }).catch(() => {
      if (!ignore) setError('الإيصالات دي لصاحب المحل الموقوف بس. ادخل بحساب صاحب المحل أو جرّب تاني.')
    })
    return () => { ignore = true }
  }, [id, search])
  return <div className="min-h-screen bg-[#fbfaf6] text-[#20352a]"><main dir="rtl" className="mx-auto max-w-lg space-y-4 px-4 py-7">
    <h1 className="font-display text-xl font-bold">إيصالات تحويل وصلت للمحل</h1>
    <p className="rounded-xl bg-amber-100 p-3 text-sm text-amber-900">المحل مش شغال دلوقتي. الصفحة دي للإطلاع على الإيصالات بس، ومفيهاش تأكيد أو تنفيذ طلبات.</p>
    {error && <p role="alert" className="text-sm font-bold">{error}</p>}
    {!rows && !error && <p>بنحمّل الإيصالات...</p>}
    {rows && <form className="flex flex-wrap items-center gap-2 text-sm" onSubmit={event => { event.preventDefault(); setSearch(code.trim().toUpperCase()) }}>
      <input aria-label="رقم الحجز" dir="ltr" className="w-28 rounded-lg border border-line bg-white p-2 uppercase" value={code} onChange={event => setCode(event.target.value)} minLength={6} maxLength={6} pattern="[A-Za-z2-9]{6}" required />
      <button type="submit" className="font-bold underline">دوّر على الإيصال</button>
      {search && <button type="button" className="underline" onClick={() => { setCode(''); setSearch('') }}>كل الإيصالات</button>}
    </form>}
    {rows?.length === 0 && <p>مفيش إيصالات مستنية مراجعة.</p>}
    {rows?.map(row => <article key={row.reference} className="space-y-2 rounded-xl border border-line bg-white p-3 text-sm">
      <p className="font-bold">إيصال تحويل وصل، ومفيش طلب اتسجل</p>
      <p>{Number(row.total).toFixed(2)} {row.currency || 'ج.م'} {row.late && '· بعد انتهاء مهلة التحويل'}</p>
      <p>رقم الحجز: <bdi className="font-mono font-bold">{row.code}</bdi></p>
      <p dir="ltr" className="break-all font-mono text-xs">{row.reference}</p>
      <div className="flex flex-wrap gap-4 font-bold">
        <a className="underline" href={`tel:${row.phone}`}>اتصل بالعميل</a>
        <button className="underline" onClick={async () => {
          setError('')
          try { setProof({ url: await suspendedReceiptImage(id, row.reference), pdf: false, label: 'إيصال التحويل' }) }
          catch { setProof(null); setRows(null); setError('مقدرناش نفتح الإيصال. اعمل تحديث للصفحة وجرب تاني.') }
        }}>افتح الإيصال</button>
      </div>
    </article>)}
    <Link className="text-sm font-bold underline" to={p('admin/subscription')}>رجوع لصفحة الاشتراك</Link>
    <ProofViewer open={proof} onClose={() => setProof(null)} />
  </main></div>
}
