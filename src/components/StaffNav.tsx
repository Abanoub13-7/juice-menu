import { Link, useLocation } from 'react-router-dom'
import { LogOut, ReceiptText, Store, Users } from 'lucide-react'
import { signOutBarista } from '../lib/baristaAuth'
import { useShopPath, useStoreConfig } from '../context/ShopContext'
import type { ShopRole } from '../lib/staff'

type Props = { admin?: boolean; role?: ShopRole | null }

/** The staff header. What it offers depends on the role in this shop. */
export default function StaffNav({ admin, role }: Props) {
  const storeConfig = useStoreConfig()
  const p = useShopPath()
  const location = useLocation()
  const manager = role === 'owner' || role === 'admin' || Boolean(admin && !role)
  const owner = role === 'owner'

  return (
    <header className="border-b border-[#e8e0d2] bg-white">
      <div className="mx-auto flex max-w-6xl flex-col gap-3 px-3 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-6 sm:py-4">
        <div className="flex items-center justify-between gap-2 sm:contents">
          <Link to={p('barista')} className="min-w-0 max-w-full font-display text-lg font-bold text-[#20352a] sm:text-xl">
            <span className="block truncate">{storeConfig.nameAr}</span>
            {storeConfig.nameEn && storeConfig.nameEn !== storeConfig.nameAr && (
              <span dir="ltr" className="block truncate text-[11px] font-normal text-[#8a9187]">{storeConfig.nameEn}</span>
            )}
          </Link>
          <div className="flex shrink-0 items-center gap-2 sm:order-3">
            {owner && <Link to="/shops" aria-label="محلاتي" className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-[#e5ded1] text-[#667367]"><Store className="h-4 w-4" aria-hidden="true" /></Link>}
            <button type="button" onClick={() => void signOutBarista()} aria-label="تسجيل الخروج" className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-[#e5ded1] text-[#667367]"><LogOut className="h-4 w-4" aria-hidden="true" /></button>
          </div>
        </div>
        <nav className="flex w-full min-w-0 items-center gap-2 overflow-x-auto pb-1 text-sm font-bold [scrollbar-width:none] sm:order-2 sm:w-auto sm:flex-none sm:overflow-visible sm:pb-0" aria-label="تنقل الموظفين">
          <Link to={p('barista')} className={`inline-flex min-h-10 shrink-0 items-center justify-center gap-1 whitespace-nowrap rounded-full px-3 ${location.pathname === p('barista') ? 'bg-[#2f805e] text-white' : 'text-[#667367]'}`}><ReceiptText className="h-4 w-4" aria-hidden="true" /> الطلبات</Link>
          {manager && <Link to={p('admin/menu')} className={`inline-flex min-h-10 shrink-0 items-center justify-center whitespace-nowrap rounded-full px-3 ${location.pathname === p('admin/menu') ? 'bg-[#f29a4a] text-[#392313]' : 'text-[#667367]'}`}>إعدادات المنيو</Link>}
          {manager && <Link to={p('admin/staff')} className={`inline-flex min-h-10 shrink-0 items-center justify-center gap-1 whitespace-nowrap rounded-full px-3 ${location.pathname === p('admin/staff') ? 'bg-[#eef5f1] text-[#2f805e]' : 'text-[#667367]'}`}><Users className="h-4 w-4" aria-hidden="true" /> الموظفين</Link>}
        </nav>
      </div>
    </header>
  )
}
