import { useEffect, useState } from 'react'
import { Monitor, Moon, Sun } from 'lucide-react'
import { CONSOLE_THEME_EVENT, getThemeChoice, setThemeChoice, type ConsoleThemeChoice } from '../lib/consoleTheme'

const NEXT: Record<ConsoleThemeChoice, ConsoleThemeChoice> = { auto: 'light', light: 'dark', dark: 'auto' }
const LABEL: Record<ConsoleThemeChoice, string> = { auto: 'المظهر: حسب الجهاز', light: 'المظهر: فاتح', dark: 'المظهر: داكن' }

export default function ThemeToggle({ className = '', asSwitch = false }: { className?: string; asSwitch?: boolean }) {
  const [choice, setChoice] = useState<ConsoleThemeChoice>(getThemeChoice)
  useEffect(() => {
    const sync = () => setChoice(getThemeChoice())
    window.addEventListener(CONSOLE_THEME_EVENT, sync)
    return () => window.removeEventListener(CONSOLE_THEME_EVENT, sync)
  }, [])
  const Icon = choice === 'light' ? Sun : choice === 'dark' ? Moon : Monitor
  // As a switch it says what the theme is right now instead of making him tap to find out.
  const deviceDark = typeof window !== 'undefined' && window.matchMedia('(prefers-color-scheme: dark)').matches
  const dark = choice === 'auto' ? deviceDark : choice === 'dark'
  if (asSwitch) {
    return (
      <button
        type="button"
        role="switch"
        aria-checked={dark}
        aria-label={dark ? 'الثيم غامق' : 'الثيم فاتح'}
        onClick={() => setThemeChoice(dark ? 'light' : 'dark')}
        className="flex min-h-11 items-center gap-3 rounded-xl px-1"
      >
        <span className="text-[12.5px] font-bold text-[#9fb8a8]">{dark ? 'غامق' : 'فاتح'}</span>
        <span className={`relative h-6 w-11 shrink-0 rounded-full border transition ${dark ? 'border-[#5aa61e] bg-[#8ee035]' : 'border-[#9fb8a8] bg-[#dbe4da]'}`}>
          <span className={`absolute top-[1px] h-5 w-5 rounded-full bg-white shadow-sm transition-all ${dark ? 'start-0.5' : 'start-[22px]'}`} />
        </span>
      </button>
    )
  }
  return (
    <button
      type="button"
      onClick={() => setThemeChoice(NEXT[choice])}
      aria-label={LABEL[choice]}
      title={LABEL[choice]}
      className={`flex shrink-0 items-center justify-center rounded-full border border-white/15 text-[#cfe3d3] active:scale-95 ${className}`}
    >
      <Icon className="h-4 w-4" aria-hidden="true" />
    </button>
  )
}
