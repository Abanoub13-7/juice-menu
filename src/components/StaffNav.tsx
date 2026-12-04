import { Link, useLocation } from 'react-router-dom'
import { LogOut, ReceiptText } from 'lucide-react'
import { signOutBarista } from '../lib/baristaAuth'
import { useShopPath, useStoreConfig } from '../context/ShopContext'

export default function StaffNav({ admin }: { admin: boolean }) {
  const storeConfig = useStoreConfig()
  const p = useShopPath()
  const location = useLocation()
  return (
    <header className="border-b border-[#e8e0d2] bg-white">
      <div className="mx-auto flex max-w-6xl flex-col gap-3 px-3 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-6 sm:py-4">
        <Link to={p('barista')} className="max-w-full truncate font-display text-lg font-bold text-[#20352a] sm:text-xl">{storeConfig.nameEn}</Link>
        <nav className="flex w-full items-center gap-2 text-sm font-bold sm:w-auto" aria-label="تنقل الموظفين">
          <Link to={p('barista')} className={`inline-flex min-h-10 flex-1 items-center justify-center gap-1 rounded-full px-3 sm:flex-none ${location.pathname === p('barista') ? 'bg-[#2f805e] text-white' : 'text-[#667367]'}`}><ReceiptText className="h-4 w-4" aria-hidden="true" /> الطلبات</Link>
          {admin && <Link to={p('admin/menu')} className={`inline-flex min-h-10 flex-1 items-center justify-center rounded-full px-3 sm:flex-none ${location.pathname === p('admin/menu') ? 'bg-[#f29a4a] text-[#392313]' : 'text-[#667367]'}`}>إعدادات المنيو</Link>}
          <button type="button" onClick={() => void signOutBarista()} aria-label="تسجيل الخروج" className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-[#e5ded1] text-[#667367]"><LogOut className="h-4 w-4" aria-hidden="true" /></button>
        </nav>
      </div>
    </header>
  )
}
