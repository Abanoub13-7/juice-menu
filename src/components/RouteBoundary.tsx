import { Component, useEffect, useState, type ErrorInfo, type ReactNode } from 'react'
import { useLocation } from 'react-router-dom'
import { CONSOLE_PAGE, ConsoleStyle, PANEL } from './consoleTokens'
import OfflineBanner from './OfflineBanner'
import { deleteSnapshot, getLatestSnapshot } from '../lib/offlineStore'
import { isSnapshotExpired } from '../lib/snapshotRetention'

/**
 * A console screen whose own code did not arrive.
 *
 * Every console and platform screen is fetched when its address is opened, so a phone
 * with no connection used to land on the app's crash screen when that fetch failed - the
 * one outcome that tells the owner nothing and offers nothing. The build now puts every
 * route's chunk in the worker's cache, so this should not happen; if it ever does, the
 * screen says what is true instead: this copy is not live, here is when it was read, and
 * here are the last figures the phone kept for it.
 *
 * A real crash, or a page that is not one of these, is still the outer guard's to report.
 */

interface Screen {
  test: RegExp
  kind: string
  title: string
}

/** One entry per console screen that keeps a saved copy, in the order the addresses have
 *  to be tested: the specific ones before the page they sit under. */
const SCREENS: Screen[] = [
  { test: /^\/platform\/shop\//, kind: 'platform-shop', title: 'المحل' },
  { test: /^\/platform\/billing/, kind: 'platform-billing', title: 'فلوس المنصة' },
  { test: /^\/platform\/subscriptions/, kind: 'platform-subscriptions', title: 'الاشتراكات' },
  { test: /^\/platform(\/|$)/, kind: 'platform', title: 'لوحة المنصة' },
  { test: /\/admin\/orders(\/|$)/, kind: 'review', title: 'طلبات جديدة' },
  { test: /\/admin\/dashboard(\/|$)/, kind: 'hub', title: 'لوحة التحكم' },
  { test: /\/admin\/overview(\/|$)/, kind: 'overview', title: 'نظرة عامة' },
  { test: /\/admin\/day(\/|$)/, kind: 'day', title: 'تقرير اليوم' },
  { test: /\/admin\/all-orders(\/|$)/, kind: 'archive', title: 'كل الطلبات' },
  { test: /\/admin\/tables(\/|$)/, kind: 'tables', title: 'الطاولات' },
  { test: /\/admin\/delivery(\/|$)/, kind: 'delivery', title: 'التوصيل' },
  { test: /\/admin\/staff(\/|$)/, kind: 'staff', title: 'الموظفين' },
  { test: /\/admin\/menu(\/|$)/, kind: 'menu', title: 'المنيو' },
  { test: /\/barista(\/|$)/, kind: 'board', title: 'شاشة الباريستا' },
]

function screenFor(pathname: string): Screen | null {
  return SCREENS.find((screen) => screen.test.test(pathname)) || null
}

/** The chunk that never came. Chrome says «Failed to fetch dynamically imported module»,
 *  Safari «Importing a module script failed», Vite raises a ChunkLoadError; a phone with
 *  no connection says one of them without naming the network. */
function isChunkFailure(error: unknown): boolean {
  const message = error instanceof Error ? `${error.name}: ${error.message}` : String(error ?? '')
  return /dynamically imported module|Importing a module script failed|error loading dynamically imported module|ChunkLoadError|Failed to fetch|NetworkError|Load failed/i.test(message)
}

function isOffline(): boolean {
  try {
    return typeof navigator !== 'undefined' && navigator.onLine === false
  } catch {
    return false
  }
}

/** The account whose copy this is, read straight off the session the page already keeps.
 *  A cold open has no way to ask the server who is signed in, and asking would fail. */
function signedInUserId(): string | null {
  try {
    for (const key of Object.keys(window.localStorage)) {
      if (!/^sb-.*-auth-token$/.test(key)) continue
      const parsed = JSON.parse(window.localStorage.getItem(key) || 'null') as
        | { user?: { id?: unknown }; currentSession?: { user?: { id?: unknown } } }
        | null
      const id = parsed?.user?.id ?? parsed?.currentSession?.user?.id
      if (typeof id === 'string' && id) return id
    }
  } catch {
    /* no session, no copy: the screen still says what is happening */
  }
  return null
}

function clockOf(value: number): string {
  try {
    return new Date(value).toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' })
  } catch {
    return new Date(value).toLocaleTimeString()
  }
}

/** What each saved figure is called on the screen it belongs to. A field with no name
 *  here is not shown at all: a key path is a note to whoever wrote the page, not a figure
 *  an owner should be reading on his own shop. */
const FIGURE_LABELS: Record<string, string> = {
  'counts.online': 'طلبات جديدة',
  'counts.all': 'كل الطلبات',
  'counts.tables': 'طاولات مفتوحة',
  'counts.staff': 'الموظفين',
  waiting: 'اشتراكات مستنية',
}

/** The figures the phone kept: a count for every list, the value for every number.
 *
 *  Only what a person can read as a figure. The copy also carries the seat this account
 *  holds («owner», true), which is not something to show an owner about his own shop, so
 *  text and flags are dropped rather than printed as raw fields. One level down is read
 *  too, because a screen's numbers usually sit under one name (the hub keeps its four
 *  counts under `counts`). A screen whose shape has no numbers simply shows none. */
function figures(data: unknown): { label: string; value: string }[] {
  const rows: { label: string; value: string }[] = []
  const read = (prefix: string, value: unknown, depth: number) => {
    if (rows.length >= 8) return
    if (Array.isArray(value)) { rows.push({ label: prefix, value: `${value.length}` }); return }
    if (typeof value === 'number' && Number.isFinite(value)) { rows.push({ label: prefix, value: String(value) }); return }
    if (depth > 0 && value && typeof value === 'object') {
      for (const [key, nested] of Object.entries(value as Record<string, unknown>)) {
        read(prefix ? `${prefix}.${key}` : key, nested, depth - 1)
        if (rows.length >= 8) return
      }
    }
  }
  if (data && typeof data === 'object') {
    for (const [key, value] of Object.entries(data as Record<string, unknown>)) {
      read(key, value, 1)
      if (rows.length >= 8) break
    }
  }
  // Only what has a name on this screen, and the name replaces the key path.
  return rows
    .filter((row) => FIGURE_LABELS[row.label])
    .map((row) => ({ label: FIGURE_LABELS[row.label], value: row.value }))
}

function SavedCopyScreen({ screen }: { screen: Screen }) {
  const [saved, setSaved] = useState<{ at: number; data: unknown } | null>(null)
  const [looked, setLooked] = useState(false)

  useEffect(() => {
    let cancelled = false
    const userId = signedInUserId()
    if (!userId) {
      setLooked(true)
      return
    }
    void getLatestSnapshot<unknown>(userId, screen.kind).then((copy) => {
      if (cancelled) return
      // A copy past its life is not the shop's state any more: this screen shows the honest
      // no-connection answer instead of figures nobody can date.
      if (copy && isSnapshotExpired(screen.kind, copy.at)) {
        void deleteSnapshot(userId, copy.shopId, screen.kind)
        setSaved(null)
        setLooked(true)
        return
      }
      setSaved(copy ? { at: copy.at, data: copy.data } : null)
      setLooked(true)
    })
    return () => { cancelled = true }
  }, [screen.kind])

  // The network coming back is the moment this screen can be itself again, so it reloads
  // then rather than waiting for the person to press something.
  useEffect(() => {
    const onOnline = () => window.location.reload()
    window.addEventListener('online', onOnline)
    return () => window.removeEventListener('online', onOnline)
  }, [])

  const rows = saved ? figures(saved.data) : []

  return (
    <div dir="rtl" className={`${CONSOLE_PAGE} pf-console pf-not-live`}>
      <ConsoleStyle />
      <div className="relative mx-auto w-full max-w-3xl lg:max-w-5xl">
        <OfflineBanner
          offline
          savedAt={saved ? saved.at : null}
          pending={0}
          failed={[]}
          syncing={false}
          keptLabel="تغييرات"
          onSync={() => window.location.reload()}
          onDropFailed={() => undefined}
        />
        <header className="mb-4 flex items-center gap-2.5">
          <img src="/platform-logo.webp" alt="" className="h-11 w-11 shrink-0" />
          <div className="min-w-0">
            <p className="text-[10.5px] font-bold tracking-wide text-[#8ee035]">آخر نسخة محفوظة على التليفون</p>
            <h1 className="font-display text-[21px] font-extrabold leading-tight text-white">{screen.title}</h1>
          </div>
        </header>

        <div className={PANEL}>
          <p className="text-[13px] leading-6 text-white/85">
            {saved
              ? `شاشة ${screen.title} نفسها مش محمّلة على التليفون، فمش قادرين نفتحها دلوقتي. الأرقام اللي كانت عليها آخر مرة محفوظة، وآخر قراءة كانت ${clockOf(saved.at)}.`
              : 'شاشة ' + screen.title + ' مش محمّلة على التليفون، ومفيش نسخة محفوظة منها على الجهاز ده لسه.'}
          </p>
          {saved && rows.length > 0 && (
            <>
              <p className="mt-3 text-[11px] font-bold text-[#8ee035]">آخر الأرقام المحفوظة</p>
              <ul className="mt-1.5 divide-y divide-white/10">
                {rows.map((row) => (
                  <li key={row.label} className="flex items-baseline justify-between gap-3 py-1.5">
                    <span dir="auto" className="min-w-0 truncate text-[12px] font-bold text-white/80">{row.label}</span>
                    <span dir="ltr" className="shrink-0 text-[13px] font-extrabold text-white">{row.value}</span>
                  </li>
                ))}
              </ul>
            </>
          )}
          {looked && !saved && (
            <p className="mt-3 text-[12px] leading-6 text-white/80">
              افتح الشاشة دي مرة والشبكة شغالة، وهتلاقيها بعد كده بتفتح من غير نت.
            </p>
          )}
          <button
            type="button"
            className="pf-allow mt-4 inline-flex min-h-10 items-center gap-2 rounded-full bg-[#8ee035] px-5 text-[13px] font-extrabold text-[#07170f]"
            onClick={() => {
              if (isOffline()) return
              window.location.reload()
            }}
          >
            تحديث
          </button>
          {isOffline() && (
            <p className="mt-2 text-[11px] text-white/80">هيتحدّث لوحده أول ما الشبكة ترجع.</p>
          )}
        </div>
      </div>
    </div>
  )
}

function Rethrow({ error }: { error: unknown }): null {
  throw error
}

interface Props {
  pathname: string
  children: ReactNode
}

interface State {
  failed: boolean
  error: unknown
}

class Boundary extends Component<Props, State> {
  state: State = { failed: false, error: null }

  static getDerivedStateFromError(error: unknown): State {
    return { failed: true, error }
  }

  componentDidCatch(error: unknown, info: ErrorInfo) {
    console.error('screen failed to load', error, info?.componentStack)
  }

  render() {
    if (!this.state.failed) return this.props.children
    const screen = screenFor(this.props.pathname)
    // A console or platform screen whose code did not arrive: the saved copy, never the
    // crash screen. Anything else is a real crash and stays the outer guard's to report.
    if (screen && (isChunkFailure(this.state.error) || isOffline())) {
      return <SavedCopyScreen screen={screen} />
    }
    return <Rethrow error={this.state.error} />
  }
}

/** Watches the address so a screen that failed is left behind the moment the person moves. */
export default function RouteGuard({ children }: { children: ReactNode }) {
  const { pathname } = useLocation()
  return <Boundary key={pathname} pathname={pathname}>{children}</Boundary>
}
