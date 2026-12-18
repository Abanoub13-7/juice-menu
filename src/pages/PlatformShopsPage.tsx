import { useCallback, useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Plus, Store } from 'lucide-react'
import PlatformNav from '../components/PlatformNav'
import PlatformShopRows from '../components/PlatformShopRows'
import { CONSOLE_PAGE, ConsoleGlow, ConsoleStyle, PageHeader, count } from '../components/console'
import { getBaristaSession } from '../lib/baristaAuth'
import { platformAdminAnswer } from '../lib/staff'
import { platformBoard } from '../lib/platformBoard'
import type { PlatformBoardData } from '../lib/platformBoard'
import TwoStepNotice from '../components/TwoStepNotice'
import OfflineBanner from '../components/OfflineBanner'
import { loadAdminSnapshot, saveAdminSnapshot } from '../lib/adminCache'
import { useOnlineRefresh } from '../hooks/useOnlineRefresh'
import { TwoStepError } from '../lib/security'

/** Every shop on the platform, one row each. The overview shows the same rows, so a shop
 *  reads the same wherever the platform owner meets it. */
export default function PlatformShopsPage() {
  const navigate = useNavigate()
  const [board, setBoard] = useState<PlatformBoardData | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  // True while the rows on screen are the copy this phone saved, not a live read.
  const [offline, setOffline] = useState(false)
  const [savedAt, setSavedAt] = useState<number | null>(null)

  const load = useCallback(async () => {
    const session = await getBaristaSession()
    if (!session) { navigate('/login', { replace: true }); return }
    const userId = session.user?.id ?? ''
    // The copy this phone kept is painted before anything is asked of the network, so a
    // console that opens with no connection is the last thing the owner saw rather than a
    // spinner for half a minute. It is labelled with the time it was read, always.
    const copy = userId ? loadAdminSnapshot<PlatformBoardData>('platform-shops', 'platform', userId) : null
    if (copy) { setBoard(copy.data); setSavedAt(copy.at); setOffline(true); setLoading(false) }
    // «Could not ask» is not «no»: only a real answer may take the page away from him.
    const admin = await platformAdminAnswer()
    if (admin === false) {
      setLoading(false)
      setError('الصفحة دي لصاحب المنصة بس')
      return
    }
    if (admin === null) {
      setLoading(false)
      if (!copy) setError('مفيش نت، فمقدرناش نجيب المحلات. جرّب تاني لما الشبكة ترجع.')
      return
    }
    try {
      const fresh = await platformBoard()
      setBoard(fresh)
      setError(null)
      setOffline(false)
      setSavedAt(null)
      if (userId) saveAdminSnapshot('platform-shops', 'platform', userId, fresh)
    } catch (err) {
      if (copy) {
        // Keep the copy on screen: it is what he last saw, and it is labelled as such.
        setOffline(true)
        setSavedAt(copy.at)
        setError(null)
      } else {
        setError(err instanceof TwoStepError ? err.message : 'تعذر تحميل بيانات المحلات')
      }
    } finally {
      setLoading(false)
    }
  }, [navigate])

  useEffect(() => { void load() }, [load])

  // The network coming back is the moment this screen can be itself again.
  useOnlineRefresh(() => { void load() })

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
        {offline && (
          <OfflineBanner
            offline
            savedAt={savedAt}
            pending={0}
            failed={[]}
            syncing={false}
            keptLabel="تغييرات"
            onSync={() => { void load() }}
            onDropFailed={() => undefined}
          />
        )}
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
        ) : board ? (
          <PlatformShopRows shops={shops} />
        ) : (
          <p className="rounded-2xl border border-white/10 bg-white/[0.04] px-4 py-3 text-sm text-[#cfe3d3]">
            لسه محمّلناش المحلات. جرّب تحديث الصفحة.
          </p>
        )}
      </div>
    </div>
  )
}
