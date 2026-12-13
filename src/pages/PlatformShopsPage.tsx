import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Plus, Store } from 'lucide-react'
import PlatformNav from '../components/PlatformNav'
import PlatformShopRows from '../components/PlatformShopRows'
import { CONSOLE_PAGE, ConsoleGlow, ConsoleStyle, PageHeader, count } from '../components/console'
import { getBaristaSession } from '../lib/baristaAuth'
import { amIPlatformAdmin } from '../lib/staff'
import { platformBoard } from '../lib/platformBoard'
import type { PlatformBoardData } from '../lib/platformBoard'
import TwoStepNotice from '../components/TwoStepNotice'
import { TwoStepError } from '../lib/security'

/** Every shop on the platform, one row each. The overview shows the same rows, so a shop
 *  reads the same wherever the platform owner meets it. */
export default function PlatformShopsPage() {
  const navigate = useNavigate()
  const [board, setBoard] = useState<PlatformBoardData | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let cancelled = false
    void (async () => {
      const session = await getBaristaSession()
      if (!session) { navigate('/login', { replace: true }); return }
      const admin = await amIPlatformAdmin().catch(() => false)
      if (cancelled) return
      if (!admin) { setLoading(false); return }
      try {
        const fresh = await platformBoard()
        if (!cancelled) setBoard(fresh)
      } catch (err) {
        if (!cancelled) setError(err instanceof TwoStepError ? err.message : 'تعذر تحميل بيانات المحلات')
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => { cancelled = true }
  }, [navigate])

  if (loading) {
    return <div className="flex min-h-screen items-center justify-center bg-[#07170f] px-6 text-sm text-[#9fb8a8]">جارِ التحميل...</div>
  }

  const shops = board?.shops ?? []

  return (
    <div dir="rtl" className={`${CONSOLE_PAGE} pf-console`}>
      <ConsoleStyle />
      <ConsoleGlow />
      <PlatformNav />
      <div className="relative z-10 mx-auto w-full max-w-3xl lg:max-w-5xl xl:max-w-6xl pt-4">
        <TwoStepNotice />
        <PageHeader
          bell={false}
          icon={<Store className="h-4 w-4" aria-hidden="true" />}
          title="المحلات"
          subtitle={board ? `${count(shops.length)} محل على المنصة، وحالة كل واحد منهم في سطر.` : undefined}
          action={
            <Link to="/shops/new" className="inline-flex min-h-10 items-center gap-2 rounded-full bg-[#8ee035] px-4 text-[12.5px] font-extrabold text-[#07170f]">
              <Plus className="h-4 w-4" aria-hidden="true" />
              إضافة محل جديد
            </Link>
          }
        />
        {/* A read that failed says so and nothing else: no empty list, no zero, no nudge to
            add a first shop. An empty screen would be a claim the page never checked. */}
        {error ? (
          <p className="rounded-2xl border border-[#ff6b6b]/30 bg-[#ff6b6b]/10 px-4 py-3 text-sm text-[#ffb4b4]">{error}</p>
        ) : (
          <PlatformShopRows shops={shops} />
        )}
      </div>
    </div>
  )
}
