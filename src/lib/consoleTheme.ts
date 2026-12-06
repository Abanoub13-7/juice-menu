// Light/dark for console and platform pages only. Customer menus keep their own look.
// Choice: 'auto' follows the device, 'light' or 'dark' is the owner's own pick and is
// remembered in this browser.
export type ConsoleThemeChoice = 'auto' | 'light' | 'dark'
const KEY = 'juice-menu-console-theme'
const EVENT = 'console-theme-change'

export function getThemeChoice(): ConsoleThemeChoice {
  try {
    const v = window.localStorage.getItem(KEY)
    return v === 'light' || v === 'dark' ? v : 'auto'
  } catch {
    return 'auto'
  }
}

export function setThemeChoice(choice: ConsoleThemeChoice) {
  try {
    if (choice === 'auto') window.localStorage.removeItem(KEY)
    else window.localStorage.setItem(KEY, choice)
  } catch {
    /* private mode: the choice lasts only for this page */
  }
  window.dispatchEvent(new Event(EVENT))
}

export function resolveTheme(choice: ConsoleThemeChoice): 'light' | 'dark' {
  if (choice !== 'auto') return choice
  return window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark'
}

export function isConsolePath(path: string) {
  return /^\/s\/[^/]+\/(admin|barista)(\/|$)/.test(path) || /^\/platform(\/|$)/.test(path)
    || /^\/d\//.test(path)
    || /^\/(login|shops|account)(\/|$)/.test(path) || /^\/(admin|barista)(\/|$)/.test(path)
}

export function applyConsoleTheme(path: string) {
  const root = document.documentElement
  if (!isConsolePath(path)) {
    root.removeAttribute('data-console-theme')
    return
  }
  root.setAttribute('data-console-theme', resolveTheme(getThemeChoice()))
}

export const CONSOLE_THEME_EVENT = EVENT
