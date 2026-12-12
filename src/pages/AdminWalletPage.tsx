import { useEffect, useState } from 'react'
import { Navigate, useLocation, useNavigate } from 'react-router-dom'
import { getBaristaSession } from '../lib/baristaAuth'
import { amIPlatformAdmin, shopAccess, type ShopRole } from '../lib/staff'
import { isSupabaseConfigured } from '../lib/supabase'
import { useShop, useShopPath } from '../context/ShopContext'

/**
 * /s/<slug>/admin/wallet: the shop's Vodafone Cash side.
 *
 * There is no separate wallet screen to build here. The wallet transfers the shop
 * receives, and the money it owes a guest on a cancelled order, are both read and settled
 * on the online-orders screen, next to the orders they belong to. This address exists so
 * that a link to it answers like every other console screen instead of quietly landing on
 * the customer's menu: it checks the role first, and a barista is told the same sentence
 * every other screen gives him rather than being dropped somewhere else.
 */
export default function AdminWalletPage() {
  const shop = useShop()
  const p = useShopPath()
  const navigate = useNavigate()
  const location = useLocation()
  const [role, setRole] = useState<ShopRole | null>(null)
  const [checking, setChecking] = useState(true)
  const [allowed, setAllowed] = useState(false)

  useEffect(() => {
    let cancelled = false
    async function evaluate() {
      if (!isSupabaseConfigured) return setChecking(false)
      const session = await getBaristaSession()
      if (!session) {
        if (!cancelled) {
          setChecking(false)
          navigate('/login', { replace: true, state: { from: location.pathname } })
        }
        return
      }
      const access = await shopAccess(shop.id).catch(() => null)
      const platformAdmin = await amIPlatformAdmin().catch(() => false)
      if (cancelled) return
      setRole(access?.role ?? null)
      setAllowed(Boolean(access?.canManage) || platformAdmin)
      setChecking(false)
    }
    void evaluate()
    return () => { cancelled = true }
  }, [location.pathname, navigate, shop.id])

  if (!isSupabaseConfigured) return <Centered>المحفظة غير متاحة — لم يتم ربط قاعدة البيانات بعد</Centered>
  if (checking) return <Centered>جارِ التحقق من الدخول...</Centered>
  if (!allowed) return <Centered>الشاشة دي لصاحب المحل أو المدير.</Centered>

  // The owner or the manager: the wallet rows live with the online orders.
  return <Navigate to={p('admin/orders')} replace state={{ wallet: true, role }} />
}

function Centered({ children }: { children: React.ReactNode }) {
  return (
    <div dir="rtl" className="flex min-h-screen flex-col items-center justify-center bg-[#07170f] px-6 text-center text-sm font-bold text-[#eef6ea]/70">
      {children}
    </div>
  )
}
