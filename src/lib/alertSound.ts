import { scopedGet, scopedSet } from './scopedStorage'

/**
 * The alert-sound preference for this device, kept in one place.
 *
 * The control that turns it on lives in the staff header and the ringer lives in the
 * orders screen, so both read and write the same preference through this module and a
 * tap on the header is heard on the next order without a reload.
 *
 * The chime itself lives here too, on one audio context shared by the whole page. It
 * used to build a fresh context for every chime, and a fresh context starts suspended:
 * the browser has to be told again that sound is allowed, which cost a moment right
 * when the order landed. That is why the sound used to arrive after the banner instead
 * of with it. One context, kept alive and resumed on any interaction, is already
 * running when the order comes.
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

let context: AudioContext | null = null

function audioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null
  const AudioContextClass = window.AudioContext || (window as typeof window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
  if (!AudioContextClass) return null
  if (!context || context.state === 'closed') {
    try { context = new AudioContextClass() } catch { context = null }
  }
  return context
}

/** Whether a chime would be heard this instant. The worker asks this before it decides
 *  to keep the phone's own notification sound, so it has to be the real state of the
 *  audio context, not a note that a gesture once happened. */
export function alertSoundRunning(): boolean {
  return context?.state === 'running'
}

/** Browsers need a gesture after every page load before Web Audio may play. This runs
 *  inside the first tap, key press or touch anywhere on the page, so the next order is
 *  heard rather than dropped silently. It is safe to call as often as we like: once the
 *  context is running this costs nothing. */
export function unlockAlertSound(): void {
  const audio = audioContext()
  if (!audio) return
  if (audio.state === 'suspended') void audio.resume().catch(() => undefined)
  // The first tap is also the first moment we are allowed to make sound, so it is the
  // right moment to read the chime file: by the first order it is already in memory.
  void preloadAlertChime()
  try {
    // A single silent sample: some browsers only leave 'suspended' once something has
    // actually been played through the context.
    const buffer = audio.createBuffer(1, 1, 22050)
    const source = audio.createBufferSource()
    source.buffer = buffer
    source.connect(audio.destination)
    source.start(0)
  } catch {
    // The browser may not support or allow Web Audio in this context.
  }
}

/**
 * The chime itself is a short recorded figure, not a synth: three rising pings that
 * still read as an alert over a blender. The file is fetched and decoded once and kept
 * as an audio buffer, so the moment an order lands there is nothing left to load - the
 * buffer starts straight on the context that is already running. If the buffer is not
 * ready yet the synth below still rings, so an alert is never silent.
 */
const CHIME_URL = '/sounds/alert-chime.mp3'
let chimeBuffer: AudioBuffer | null = null
let chimeLoading: Promise<AudioBuffer | null> | null = null

/** Reads and decodes the chime once, into memory. Safe to call as often as we like. */
export function preloadAlertChime(): Promise<AudioBuffer | null> {
  const audio = audioContext()
  if (!audio) return Promise.resolve(null)
  if (chimeBuffer) return Promise.resolve(chimeBuffer)
  if (chimeLoading) return chimeLoading
  chimeLoading = fetch(CHIME_URL)
    .then((response) => (response.ok ? response.arrayBuffer() : Promise.reject(new Error(String(response.status)))))
    .then((bytes) => audio.decodeAudioData(bytes))
    .then((buffer) => { chimeBuffer = buffer; return buffer })
    .catch(() => null)
  return chimeLoading
}

/** Plays the chime whether or not the device's sound preference is on, for the small
 *  preview in the console. It is the same sound an order makes, nothing separate. */
export function previewAlertChime(): void {
  const audio = audioContext()
  if (!audio) return
  if (audio.state === 'suspended') {
    void audio.resume().then(() => { void preloadAlertChime().then(() => chime(audio)) }).catch(() => undefined)
    return
  }
  void preloadAlertChime().then(() => chime(audio))
}

/** One chime, for a real order. */
export function playAlertChime(): void {
  const audio = audioContext()
  if (!audio) return
  if (audio.state === 'suspended') {
    // Allowed but asleep: start it and ring as soon as it is up. Nothing waits on this.
    void audio.resume().then(() => chime(audio)).catch(() => undefined)
    return
  }
  chime(audio)
}

function chime(audio: AudioContext): void {
  if (chimeBuffer) {
    const master = audio.createGain()
    master.gain.value = 0.95
    master.connect(audio.destination)
    const source = audio.createBufferSource()
    source.buffer = chimeBuffer
    source.connect(master)
    source.onended = () => { try { master.disconnect() } catch { /* already gone */ } }
    source.start(audio.currentTime)
    return
  }
  // Not decoded yet: ring the synth now and have the file ready for the next order.
  void preloadAlertChime()
  synthChime(audio)
}

/** The fallback tone, used only until the recorded chime is in memory. */
function synthChime(audio: AudioContext): void {
  const now = audio.currentTime
  const master = audio.createGain()
  master.gain.value = 0.95
  master.connect(audio.destination)
  // [start offset, frequency, length] - two short rising pairs, about 0.5s in all.
  // Tighter than it was: the alert should be heard and over, not a slow tune.
  const pattern: Array<[number, number, number]> = [
    [0, 988, 0.09],
    [0.11, 1319, 0.11],
    [0.27, 988, 0.09],
    [0.38, 1568, 0.15],
  ]
  for (const [offset, frequency, length] of pattern) {
    const oscillator = audio.createOscillator()
    const gain = audio.createGain()
    oscillator.type = 'triangle'
    oscillator.frequency.setValueAtTime(frequency, now + offset)
    gain.gain.setValueAtTime(0.0001, now + offset)
    gain.gain.exponentialRampToValueAtTime(0.55, now + offset + 0.02)
    gain.gain.setValueAtTime(0.55, now + offset + length * 0.6)
    gain.gain.exponentialRampToValueAtTime(0.0001, now + offset + length)
    oscillator.connect(gain)
    gain.connect(master)
    oscillator.start(now + offset)
    oscillator.stop(now + offset + length + 0.02)
  }
  // The master is dropped once the last note is over; the context itself stays.
  window.setTimeout(() => { try { master.disconnect() } catch { /* already gone */ } }, 1500)
}
