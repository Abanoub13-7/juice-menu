import { useEffect, useState } from 'react'
import { Monitor, Moon, Sun } from 'lucide-react'
import { CONSOLE_THEME_EVENT, getThemeChoice, setThemeChoice, type ConsoleThemeChoice } from '../lib/consoleTheme'

const NEXT: Record<ConsoleThemeChoice, ConsoleThemeChoice> = { auto: 'light', light: 'dark', dark: 'auto' }
const LABEL: Record<ConsoleThemeChoice, string> = { auto: 'المظهر: حسب الجهاز', light: 'المظهر: فاتح', dark: 'المظهر: داكن' }

export default function ThemeToggle({ className = '' }: { className?: string }) {
  const [choice, setChoice] = useState<ConsoleThemeChoice>(getThemeChoice)
  useEffect(() => {
    const sync = () => setChoice(getThemeChoice())
    window.addEventListener(CONSOLE_THEME_EVENT, sync)
    return () => window.removeEventListener(CONSOLE_THEME_EVENT, sync)
  }, [])
  const Icon = choice === 'light' ? Sun : choice === 'dark' ? Moon : Monitor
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
