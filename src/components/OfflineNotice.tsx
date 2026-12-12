import { WifiOff, Wifi } from 'lucide-react'
import { useLanguage } from '../lib/language'
import { useBackOnline, useOnline } from '../lib/offline'

/**
 * The one line a guest needs when the phone loses its connection: the menu still works,
 * the order does not. It comes back as a short confirmation when the connection returns,
 * then leaves the screen alone.
 */
export default function OfflineNotice({ showOffline = true }: { showOffline?: boolean }) {
  const online = useOnline()
  const back = useBackOnline(online)
  const { t } = useLanguage()
  // The menu keeps its own card for this («منيو محفوظ من آخر زيارة»), and two notices
  // saying the same thing is noise. Everywhere else the pill is the only word on it.
  // Nothing at all where the page already tells the story itself: the menu's saved-copy
  // card appears when the connection drops and goes when it returns, which is the
  // confirmation. A pill on top of that would cover a product row for no reason.
  if (!showOffline) return null
  if (!back && online) return null
  return (
    <div
      dir="auto"
      role="status"
      aria-live="polite"
      className="pointer-events-none fixed inset-x-0 bottom-0 z-[60] flex justify-center px-3 pb-[max(18px,calc(env(safe-area-inset-bottom)+84px))]"
    >
      <p
        className={`flex max-w-[92vw] items-center gap-2 rounded-full px-3.5 py-2 text-[12px] font-bold shadow-[0_6px_18px_rgba(0,0,0,0.14)] ${
          back ? 'bg-[#2f805e] text-white' : 'bg-[#fff4e2] text-[#7a4a00] ring-1 ring-[#e8cfa6]'
        }`}
      >
        {back ? <Wifi className="h-3.5 w-3.5" aria-hidden="true" /> : <WifiOff className="h-3.5 w-3.5" aria-hidden="true" />}
        {back ? t('backOnline') : t('offlineMenuOpen')}
      </p>
    </div>
  )
}
