/** Reading the shop's delivery hours as a guest reads them.
 *
 *  The hours come from the shop row, keyed "0".."6" by day of week where 0 is
 *  Sunday (the database's numbering). A window whose close time is earlier than
 *  its open time runs past midnight, which is how the shop's 12:00-02:00 day is
 *  stored, and Saturday closes at 05:00.
 *
 *  This module is deliberately pure: no client, no clock of its own. The guest
 *  page passes the moment it wants and gets a label back.
 */

export type DeliveryWindow = { open?: string; close?: string; closed?: boolean }
export type DeliveryWeek = Record<string, DeliveryWindow | undefined>

const ARABIC_DIGITS = ['٠', '١', '٢', '٣', '٤', '٥', '٦', '٧', '٨', '٩']
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

/** The shop's own timezone unless a row says otherwise. */
export const SHOP_TIMEZONE = 'Africa/Cairo'

export function toArabicDigits(value: string): string {
  return value.replace(/\d/g, (digit) => ARABIC_DIGITS[Number(digit)])
}

/** "14:30" is 870 minutes into the day. Anything unreadable comes back as -1. */
export function minutesOfDay(value?: string): number {
  if (!value) return -1
  const match = /^(\d{1,2}):(\d{2})$/.exec(value.trim())
  if (!match) return -1
  const hours = Number(match[1])
  const minutes = Number(match[2])
  if (hours > 23 || minutes > 59) return -1
  return hours * 60 + minutes
}

/** The shop's wall clock right now: weekday 0..6 (0 is Sunday) and minutes since midnight. */
export function shopClock(timezone: string = SHOP_TIMEZONE, at: Date = new Date()): { day: number; minutes: number } {
  let parts: Intl.DateTimeFormatPart[]
  try {
    parts = new Intl.DateTimeFormat('en-US', {
      timeZone: timezone,
      weekday: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).formatToParts(at)
  } catch {
    parts = new Intl.DateTimeFormat('en-US', { weekday: 'short', hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(at)
  }
  const part = (type: string) => parts.find((item) => item.type === type)?.value ?? ''
  const day = WEEKDAYS.indexOf(part('weekday'))
  const hours = Number(part('hour')) % 24
  const minutes = Number(part('minute'))
  return { day: day < 0 ? 0 : day, minutes: hours * 60 + minutes }
}

/** How the shop says a clock time out loud: «١٢ الضهر»، «٢:٣٠ بعد الضهر»، «٨ بالليل». */
export function openingLabel(time: string): { ar: string; en: string } {
  const total = minutesOfDay(time)
  const hour24 = Math.floor(total / 60)
  const minute = total % 60
  const hour12 = hour24 % 12 === 0 ? 12 : hour24 % 12
  const arPeriod =
    hour24 >= 5 && hour24 < 12 ? 'الصبح'
      : hour24 === 12 ? 'الضهر'
        : hour24 > 12 && hour24 < 17 ? 'بعد الضهر'
          : hour24 >= 17 && hour24 < 20 ? 'المغرب'
            : hour24 >= 20 ? 'بالليل'
              : 'بعد نص الليل'
  const arClock = minute === 0 ? String(hour12) : `${hour12}:${String(minute).padStart(2, '0')}`
  const enClock = minute === 0 ? String(hour12) : `${hour12}:${String(minute).padStart(2, '0')}`
  return {
    ar: `${toArabicDigits(arClock)} ${arPeriod}`,
    en: `${enClock} ${hour24 < 12 ? 'AM' : 'PM'}`,
  }
}

export interface NextOpening {
  /** 0 means later today, 1 means tomorrow. */
  inDays: number
  /** The window that opens, as it is stored. */
  time: string
  label: { ar: string; en: string }
}

/**
 * The next moment the delivery line opens, or null when the shop has no window
 * ahead of it at all. A window that is open right now is not "next": the caller
 * only asks when the shop is closed.
 */
export function nextDeliveryOpening(
  hours: DeliveryWeek | undefined,
  timezone: string = SHOP_TIMEZONE,
  at: Date = new Date(),
): NextOpening | null {
  if (!hours) return null
  const { day, minutes } = shopClock(timezone, at)
  for (let offset = 0; offset <= 7; offset += 1) {
    const weekday = (day + offset) % 7
    const window = hours[String(weekday)]
    if (!window || window.closed) continue
    const open = minutesOfDay(window.open)
    if (open < 0) continue
    // Later today only if the door has not opened yet; every later day counts as is.
    if (offset === 0 && open <= minutes) continue
    return { inDays: offset, time: window.open as string, label: openingLabel(window.open as string) }
  }
  return null
}

export interface DeliverySlot {
  /** The moment the guest is asking for, as an ISO string. */
  value: string
  label: { ar: string; en: string }
  inDays: number
}

/**
 * The times a guest can ask for: every half hour inside the shop's own delivery
 * hours, from a little ahead of now to closing, for today and the next two days.
 * A shut day offers nothing, so a shop that is closed never shows a bookable slot.
 * The server judges the moment again against the same hours, so a stale page
 * cannot slip a closed time through.
 */
export function deliverySlots(
  hours: DeliveryWeek | undefined,
  timezone: string = SHOP_TIMEZONE,
  at: Date = new Date(),
): DeliverySlot[] {
  if (!hours) return []
  // The value of a slot is the moment itself, rounded down to the minute. Built from a
  // fresh `new Date()` it changed on every render by a few milliseconds, so a <select>
  // could never hold the guest's pick: the option he chose no longer existed by the time
  // React set the value, and the browser fell back to the first one. Rounding to the
  // minute makes the same slot the same string every time it is built.
  const atMinute = new Date(Math.floor(at.getTime() / 60000) * 60000)
  const { day, minutes } = shopClock(timezone, atMinute)
  const out: DeliverySlot[] = []
  // A trading day runs from its opening to its closing, even when the closing lands
  // after midnight: a shop open 12:00-02:00 sells until 2 AM of the same day, so its
  // 12:30 AM slots belong to today's list and not to tomorrow's. Yesterday's window is
  // walked too, because at 12:30 AM the shop is still inside the day that opened at
  // noon yesterday.
  for (let offset = -1; offset <= 2; offset += 1) {
    const weekday = ((day + offset) % 7 + 7) % 7
    const window = hours[String(weekday)]
    if (!window || window.closed) continue
    const open = minutesOfDay(window.open)
    const close = minutesOfDay(window.close)
    if (open < 0 || close < 0) continue
    // How long the window stays open, counted straight through midnight when it
    // closes later than it opens.
    const length = close > open ? close - open : 24 * 60 - open + close
    const word = offset <= 0 ? { ar: 'النهارده', en: 'today' } : offset === 1 ? { ar: 'بكرة', en: 'tomorrow' } : { ar: 'بعد بكرة', en: 'in two days' }
    // Every hour the shop is open, measured from today's midnight so a slot past
    // midnight simply keeps counting. The guest picks an hour, not a wall of half hours.
    for (let mark = open; mark <= open + length - 60; mark += 60) {
      const fromMidnight = offset * 1440 + mark
      // Nothing sooner than half an hour from now, so a guest never picks a time the
      // kitchen cannot make.
      if (fromMidnight < minutes + 30) continue
      const clock = `${String(Math.floor((mark % 1440) / 60)).padStart(2, '0')}:${String(mark % 60).padStart(2, '0')}`
      const time = openingLabel(clock)
      out.push({
        value: new Date(atMinute.getTime() + (fromMidnight - minutes) * 60000).toISOString(),
        inDays: Math.floor(fromMidnight / 1440),
        label: { ar: `${word.ar} ${time.ar}`, en: `${word.en} ${time.en}` },
      })
    }
  }
  return out
}
