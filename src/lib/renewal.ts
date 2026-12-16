import { useEffect, useState } from 'react'
import { shopBillingOverview, trialDaysLeft } from './shopSubscription'
import { useShopIfReady, useShopSubscription } from '../context/ShopContext'

/**
 * The one number that decides when a shop is told its time is running out.
 *
 * The console countdown draws its warning state from it, and the console sends it with the
 * notification call so the daily reminder starts on the same day. Change it here and both
 * move together; the database's own default is only there for a caller that sends nothing.
 */
export const RENEWAL_WARNING_DAYS = 5

export type RenewalState = 'none' | 'ok' | 'warning' | 'today' | 'expired'

export interface Renewal {
  state: RenewalState
  /** Whole days left, counted in Cairo days. 0 is the last day, negative is past. */
  days: number | null
  /** True while the shop is on a trial rather than a paid plan. */
  onTrial: boolean
  /** The day it ends: the trial's last day, or the plan's due date. */
  until: string | null
}

const NONE: Renewal = { state: 'none', days: null, onTrial: false, until: null }

export function renewalState(days: number | null): RenewalState {
  if (days === null) return 'none'
  if (days < 0) return 'expired'
  if (days === 0) return 'today'
  return days <= RENEWAL_WARNING_DAYS ? 'warning' : 'ok'
}

/** Formal Arabic for a number of days, for the owner-facing subscription wording. */
export function daysInArabic(days: number): string {
  if (days === 1) return 'يوم واحد'
  if (days === 2) return 'يومان'
  if (days >= 3 && days <= 10) return `${days} أيام`
  return `${days} يومًا`
}

/** Only the noun, for the places that already print the number: «4 أيام», not «4 يوم».
 *  Arabic counts its days in four shapes and a template that hardcodes one of them reads
 *  wrong for every other number. */
export function daysWord(days: number): string {
  if (days === 1) return 'يوم'
  if (days === 2) return 'يومين'
  if (days >= 3 && days <= 10) return 'أيام'
  return 'يومًا'
}

/** The sentence the owner reads, in the formal voice the subscription wording uses. */
export function countdownPhrase(renewal: Renewal): string {
  const trial = renewal.onTrial
  if (renewal.state === 'none' || renewal.days === null) return ''
  if (renewal.state === 'expired') return trial ? 'انتهت فترة التجربة' : 'انتهى الاشتراك'
  if (renewal.state === 'today') return trial ? 'تنتهي فترة التجربة اليوم' : 'ينتهي الاشتراك اليوم'
  const left = `متبقي ${daysInArabic(renewal.days)}`
  return trial ? `${left} من فترة التجربة` : left
}

/** After «بعد» the two days take their other form: «بعد يومين», not «بعد يومان». */
export function daysAfterArabic(days: number): string {
  if (days === 2) return 'يومين'
  return daysInArabic(days)
}

/** The same thing for the reminder, where the sentence has to say what to do about it. */
export function reminderLines(renewal: Renewal): { title: string; body: string } {
  const trial = renewal.onTrial
  if (renewal.state === 'none' || renewal.days === null) return { title: '', body: '' }
  if (renewal.state === 'expired') {
    return {
      title: trial ? 'انتهت فترة التجربة' : 'انتهى الاشتراك',
      body: trial ? 'اشترك حتى يعود المحل للعمل' : 'جدّد الاشتراك حتى يعود المحل للعمل',
    }
  }
  if (renewal.state === 'today') {
    return {
      title: trial ? 'تنتهي فترة التجربة اليوم' : 'ينتهي الاشتراك اليوم',
      body: trial ? 'اشترك اليوم حتى لا يتوقف المحل' : 'جدّد اليوم حتى لا يتوقف المحل',
    }
  }
  return {
    title: trial
      ? `تنتهي فترة التجربة بعد ${daysAfterArabic(renewal.days)}`
      : `ينتهي اشتراكك بعد ${daysAfterArabic(renewal.days)}`,
    body: trial ? 'اشترك قبل أن تنتهي التجربة' : 'جدّد قبل أن يتوقف المحل',
  }
}

/** Kept for a minute: every console page asks, and the answer only changes by the day. */
const answers = new Map<string, { at: number; answer: Promise<{ days: number | null; due: string | null }> }>()
const FRESH_MS = 60_000

function planDays(shopId: string): Promise<{ days: number | null; due: string | null }> {
  const kept = answers.get(shopId)
  if (kept && Date.now() - kept.at < FRESH_MS) return kept.answer
  const answer = shopBillingOverview(shopId)
    .then((overview) => ({
      days: typeof overview?.days_left === 'number' ? overview.days_left : null,
      due: overview?.due_on ?? null,
    }))
    .catch(() => ({ days: null, due: null }))
  answers.set(shopId, { at: Date.now(), answer })
  return answer
}

/** Forget the kept answer, for example right after a payment is confirmed. */
export function forgetRenewal(shopId?: string): void {
  if (shopId) answers.delete(shopId)
  else answers.clear()
}

/**
 * How much time the shop has left: the trial's last day when it is on one, otherwise the
 * plan's due date, both read from the fields the platform already keeps. A shop the
 * database has no date for simply has no countdown.
 */
export function useRenewal(): Renewal {
  const subscription = useShopSubscription()
  const shop = useShopIfReady()
  const trialDays = trialDaysLeft(subscription)
  const [plan, setPlan] = useState<{ days: number | null; due: string | null } | null>(null)

  useEffect(() => {
    if (!shop?.id || trialDays !== null) return
    let cancelled = false
    void planDays(shop.id).then((value) => { if (!cancelled) setPlan(value) })
    return () => { cancelled = true }
  }, [shop?.id, trialDays])

  if (trialDays !== null) {
    return {
      state: renewalState(trialDays),
      days: trialDays,
      onTrial: true,
      until: subscription?.trial_until ?? null,
    }
  }
  if (!plan) return NONE
  return { state: renewalState(plan.days), days: plan.days, onTrial: false, until: plan.due }
}
