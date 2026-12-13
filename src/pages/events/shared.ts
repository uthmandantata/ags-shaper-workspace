import { HUB_TIME_ZONE } from '../../lib/dates'

// Event types and date helpers shared by the events page, its form and the check-in page.
// Times are entered and shown in Abuja time (WAT, UTC+1 all year).

export type HubEvent = {
  id: string
  title: string
  description: string | null
  starts_at: string
  ends_at: string | null
  venue: string | null
  city: string | null
  is_online: boolean
  audience: 'members' | 'public'
  show_on_website: boolean
  photos_link: string | null
  committee_id: string | null
  project_id: string | null
  created_by: string | null
}

export const EVENT_COLUMNS =
  'id, title, description, starts_at, ends_at, venue, city, is_online, audience, show_on_website, photos_link, committee_id, project_id, created_by'

const fmt = (opts: Intl.DateTimeFormatOptions, locale = 'en-GB') => new Intl.DateTimeFormat(locale, { timeZone: HUB_TIME_ZONE, ...opts })
const dayKeyFmt = fmt({ year: 'numeric', month: '2-digit', day: '2-digit' }, 'en-CA')
const timeFmt = fmt({ hour: 'numeric', minute: '2-digit', hourCycle: 'h12' }, 'en-US')
const time24Fmt = fmt({ hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
const fullDateFmt = fmt({ day: 'numeric', month: 'short', year: 'numeric' })

/** The day an event falls on in Abuja, as YYYY-MM-DD */
export const dayKey = (ts: string) => dayKeyFmt.format(new Date(ts))
/** 2:00 PM */
export const clockTime = (ts: string) => timeFmt.format(new Date(ts))
/** 14:00, for time inputs */
export const inputTime = (ts: string) => time24Fmt.format(new Date(ts))
/** 20 Aug 2026 */
export const fullDate = (ts: string) => fullDateFmt.format(new Date(ts))

/** A date and time typed in Abuja time, as a timestamp */
export const hubTimestamp = (date: string, time: string) => `${date}T${time}:00+01:00`

/** When the event is over: its end, or six hours after the start (as in check_in()) */
export const eventEnd = (e: Pick<HubEvent, 'starts_at' | 'ends_at'>) =>
  e.ends_at ? new Date(e.ends_at).getTime() : new Date(e.starts_at).getTime() + 6 * 3_600_000

/** check_in() accepts codes from two hours before the start to two hours after the end */
export function checkInOpen(e: Pick<HubEvent, 'starts_at' | 'ends_at'>, now = Date.now()): boolean {
  return now >= new Date(e.starts_at).getTime() - 2 * 3_600_000 && now <= eventEnd(e) + 2 * 3_600_000
}

/** "UN House, Abuja", "Online", or a fallback */
export function place(e: Pick<HubEvent, 'venue' | 'city' | 'is_online'>): string {
  const where = [e.venue, e.city].filter(Boolean).join(', ')
  if (e.is_online) return where ? `Online · ${where}` : 'Online'
  return where || 'Place to be confirmed'
}

/** The link a Shaper's phone opens when they scan the code at the door */
export const checkInUrl = (code: string) => `${window.location.origin}/events/check-in/${encodeURIComponent(code)}`
