import { scopedGet, scopedSet } from './scopedStorage'

/**
 * The alert-sound preference for this device, kept in one place.
 *
 * The control that turns it on lives in the staff header and the ringer lives in the
 * orders screen, so both read and write the same preference through this module and a
 * tap on the header is heard on the next order without a reload.
 */
const SOUND_KEY = 'juice-menu-order-alert-sound'

type Listener = (on: boolean) => void
const listeners = new Set<Listener>()

export function alertSoundOn(): boolean {
  try { return scopedGet(SOUND_KEY) !== 'off' } catch { return true }
}

export function setAlertSound(on: boolean): void {
  try { scopedSet(SOUND_KEY, on ? 'on' : 'off') } catch { /* Storage is optional. */ }
  for (const listener of listeners) listener(on)
}

export function onAlertSoundChange(listener: Listener): () => void {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

/** Browsers need a gesture after every page load before Web Audio may play. This runs
 *  inside the tap that asked for the sound, so the next order is heard rather than
 *  dropped silently. */
export function unlockAlertSound(): void {
  const AudioContextClass = window.AudioContext || (window as typeof window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
  if (!AudioContextClass) return
  try {
    const context = new AudioContextClass()
    void context.resume().finally(() => { void context.close() })
  } catch {
    // The browser may not support or allow Web Audio in this context.
  }
}
