import { useEffect, useRef } from 'react'
import { CloudOff, RefreshCw, Upload } from 'lucide-react'
import { announceLiveAgain } from '../lib/liveNotice'

/**
 * The line above the owner's screens that says two things plainly: the data on screen
 * is the last copy the phone saved, and what he changes now is kept and will be sent.
 *
 * It never says «خطأ» for a dropped connection. Nothing is broken and nothing is lost,
 * so the screen says what is true instead of asking him to do anything.
 */
export interface OfflineBannerProps {
  /** False while the phone believes it is connected and only the queue is waiting. */
  offline: boolean
  savedAt: number | null
  pending: number
  failed: { id: string; error?: string }[]
  syncing: boolean
  onSync: () => void
  onDropFailed: (id: string) => void
  /** What was kept, e.g. «تعديلات المنتجات». */
  keptLabel: string
}

function clockOf(value: number): string {
  try {
    return new Date(value).toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' })
  } catch {
    return new Date(value).toLocaleTimeString()
  }
}

export default function OfflineBanner({ offline, savedAt, pending, failed, syncing, onSync, onDropFailed, keptLabel }: OfflineBannerProps) {
  // This banner leaving the screen is the one moment a page is provably live again: it is
  // drawn only while the screen is showing its saved copy, and the page drops it when its
  // own read from the database came back. So the confirmation comes from here instead of
  // from the network flag, which can be up while the shop's server is still unreachable.
  const wasOffline = useRef(false)
  const announce = useRef(() => {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return
    announceLiveAgain()
  })
  useEffect(() => {
    if (offline) { wasOffline.current = true; return }
    if (!wasOffline.current) return
    wasOffline.current = false
    announce.current()
  }, [offline])
  // Leaving the page while it was not live is not a reconnect: the network check above
  // keeps that quiet, and a real reconnect still gets its line.
  useEffect(() => () => { if (wasOffline.current) announce.current() }, [])

  return (
    <div className="mb-4 space-y-2">
      <div className="rounded-xl border border-[#ff9f1c]/35 bg-[#ff9f1c]/10 px-3 py-2.5">
        <div className="flex items-start gap-2 text-[12px] leading-5 text-[#ffcf8a]">
          <CloudOff className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <p className="min-w-0 flex-1">
            {offline ? (
              <>
                <span className="font-bold text-[#ff9f1c]">مفيش نت — الشاشة دي مش لايف</span>
                {savedAt ? ` — آخر تحديث ${clockOf(savedAt)}.` : '.'}{' '}
                اللي على الشاشة آخر حاجة وصلت للتليفون، وممكن يكون فيه جديد مش ظاهر.
                {(pending > 0 || failed.length > 0) && ' التعديلات اللي عملتها محفوظة على التليفون وهتترفع أول ما الشبكة ترجع.'}
              </>
            ) : (
              <>
                <span className="font-bold text-[#ff9f1c]">فيه تغييرات في الطريق للداتابيز.</span>{' '}
                بتترفع لوحدها، وتقدر ترفعها دلوقتي.
              </>
            )}
          </p>
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          {pending > 0 && (
            <span className="rounded-full bg-[#ff9f1c]/20 px-2 py-0.5 text-[11px] font-bold text-[#ffcf8a]">
              {pending} {keptLabel} مستنية الرفع
            </span>
          )}
          <button
            type="button"
            onClick={onSync}
            disabled={syncing || pending === 0}
            className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-[#ff9f1c]/40 bg-[#ff9f1c]/15 px-3 text-[12px] font-bold text-[#ffcf8a] disabled:opacity-40"
          >
            {syncing ? <RefreshCw className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : <Upload className="h-3.5 w-3.5" aria-hidden="true" />}
            {syncing ? 'بيرفع...' : 'ارفع دلوقتي'}
          </button>
        </div>
      </div>
      {failed.length > 0 && (
        <div className="rounded-xl border border-[#ff6b6b]/35 bg-[#ff6b6b]/10 px-3 py-2.5 text-[12px] leading-5 text-[#ffb3b3]">
          <p className="font-bold text-[#ff9a9a]">{failed.length} تغيير الداتابيز رفضته، محتاج مراجعتك:</p>
          <ul className="mt-1 space-y-1">
            {failed.map((entry) => (
              <li key={entry.id} className="flex items-center justify-between gap-2">
                <span className="min-w-0 truncate">{entry.error || 'رفضها السيرفر'}</span>
                <button type="button" onClick={() => onDropFailed(entry.id)} className="shrink-0 rounded-md border border-[#ff6b6b]/40 px-2 py-0.5 text-[11px] font-bold text-[#ffb3b3]">مسح</button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}
