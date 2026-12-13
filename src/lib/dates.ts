// Dates are shown in Abuja time, whatever the device's own time zone.
export const HUB_TIME_ZONE = 'Africa/Lagos'

const parts = (d: Date, opts: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat('en-GB', { timeZone: HUB_TIME_ZONE, ...opts }).format(d)

/** Today in Abuja as YYYY-MM-DD */
export function todayIso(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: HUB_TIME_ZONE }).format(new Date())
}

/** Add days to a YYYY-MM-DD date */
export function addDays(iso: string, days: number): string {
  const d = new Date(`${iso}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

/** Whole days from a to b (both YYYY-MM-DD) */
export function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86_400_000)
}

/** A YYYY-MM-DD date or a timestamp as a Date. Plain dates are read as midday in Abuja. */
function toDate(value: string): Date {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(`${value}T12:00:00+01:00`) : new Date(value)
}

/** Friday, 11 December 2026 */
export function longDate(d: Date = new Date()): string {
  return parts(d, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
}

/** 20 November */
export function dayMonth(value: string): string {
  return parts(toDate(value), { day: 'numeric', month: 'long' })
}

/** 15 Dec */
export function shortDayMonth(value: string): string {
  return parts(toDate(value), { day: 'numeric', month: 'short' })
}

/** Monday */
export function weekday(value: string): string {
  return parts(toDate(value), { weekday: 'long' })
}

/** { month: 'DEC', day: '13', weekday: 'SUN' } for the date tiles */
export function dateTile(value: string) {
  const d = toDate(value)
  return {
    month: parts(d, { month: 'short' }).toUpperCase(),
    day: parts(d, { day: 'numeric' }),
    weekday: parts(d, { weekday: 'short' }).toUpperCase(),
  }
}

/** Good morning / afternoon / evening, by the hour in Abuja */
export function greeting(d: Date = new Date()): string {
  const hour = Number(new Intl.DateTimeFormat('en-GB', { timeZone: HUB_TIME_ZONE, hour: 'numeric', hourCycle: 'h23' }).format(d))
  if (hour < 12) return 'Good morning'
  if (hour < 17) return 'Good afternoon'
  return 'Good evening'
}

/**
 * First day of the hub year, used for "this term" totals (hours, meetings).
 * A hub year such as 2026-2027 runs from July 2026; handover itself is in late June.
 */
export function termStart(hubYear: string | null): string {
  const year = hubYear?.match(/^(\d{4})-/)?.[1] ?? todayIso().slice(0, 4)
  return `${year}-07-01`
}

export const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
]

/** Mar 2025 */
export function monthYear(value: string): string {
  return parts(toDate(value), { month: 'short', year: 'numeric' })
}

/** 10 Jan 2027, or "Mar 2025" for month-only dates (stored as the 1st) */
export function looseDate(value: string): string {
  if (/^\d{4}-\d{2}-01$/.test(value)) return monthYear(value)
  return parts(toDate(value), { day: 'numeric', month: 'short', year: 'numeric' })
}

/** today, yesterday, 3 days ago, 2 weeks ago, 4 months ago */
export function timeAgo(value: string, now: Date = new Date()): string {
  const days = Math.floor((now.getTime() - toDate(value).getTime()) / 86_400_000)
  if (days <= 0) return 'today'
  if (days === 1) return 'yesterday'
  if (days < 14) return `${days} days ago`
  if (days < 60) return `${Math.floor(days / 7)} weeks ago`
  if (days < 730) return `${Math.floor(days / 30)} months ago`
  return `${Math.floor(days / 365)} years ago`
}

/** Monday of the current week in Abuja, as YYYY-MM-DD */
export function weekStart(iso: string = todayIso()): string {
  const day = new Date(`${iso}T12:00:00Z`).getUTCDay() // 0 = Sunday
  return addDays(iso, day === 0 ? -6 : 1 - day)
}

/** 1 Nov 2026 (always the full date, unlike looseDate) */
export function dayMonthYear(value: string): string {
  return parts(toDate(value), { day: 'numeric', month: 'short', year: 'numeric' })
}
