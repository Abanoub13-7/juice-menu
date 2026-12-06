import { useEffect } from 'react'
import { useLocation } from 'react-router-dom'
import { applyConsoleTheme, CONSOLE_THEME_EVENT } from '../lib/consoleTheme'

// Keeps <html data-console-theme> in step with the route, the owner's choice and the device.
export default function ConsoleThemeSync() {
  const { pathname } = useLocation()
  useEffect(() => {
    const run = () => applyConsoleTheme(pathname)
    run()
    const mq = window.matchMedia('(prefers-color-scheme: light)')
    mq.addEventListener('change', run)
    window.addEventListener(CONSOLE_THEME_EVENT, run)
    window.addEventListener('storage', run)
    return () => {
      mq.removeEventListener('change', run)
      window.removeEventListener(CONSOLE_THEME_EVENT, run)
      window.removeEventListener('storage', run)
    }
  }, [pathname])
  return null
}
