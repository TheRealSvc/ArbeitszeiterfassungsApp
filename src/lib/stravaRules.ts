import { dateKey, pad, toMin } from './time'
import { emptyDay, type DayEntry, type MonthData } from './types'

export interface StravaActivity {
  sport_type?: string
  type?: string
  start_date_local: string // local wall-clock time, with a misleading trailing 'Z'
  elapsed_time: number // seconds
}

export const RULES = {
  morningFrom: 6 * 60, morningTo: 10 * 60 + 45, // ride ENDS in this window -> work start
  eveningFrom: 15 * 60, eveningTo: 22 * 60,     // ride STARTS in this window -> work end
}

const CYCLING = new Set(['Ride', 'EBikeRide', 'GravelRide', 'MountainBikeRide', 'EMountainBikeRide'])
const hhmm = (m: number) => `${pad(Math.floor(m / 60))}:${pad(m % 60)}`

/**
 * Derive work start/end from cycling activities (Mon-Fri only).
 * Only fills empty start/end on days without an absence or home-office flag; manual entries win.
 * Returns the changed days only.
 */
export function applyStravaRules(acts: StravaActivity[], existing: MonthData): MonthData {
  const byDay = new Map<string, { startMin: number; endMin: number }[]>()
  for (const a of acts) {
    if (!CYCLING.has(a.sport_type ?? a.type ?? '')) continue
    const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(a.start_date_local)
    if (!m) continue
    const [y, mo, d, h, mi] = m.slice(1).map(Number)
    const wd = new Date(Date.UTC(y, mo - 1, d)).getUTCDay()
    if (wd === 0 || wd === 6) continue
    const startMin = h * 60 + mi
    const key = dateKey(y, mo - 1, d)
    byDay.set(key, [...(byDay.get(key) ?? []), { startMin, endMin: startMin + Math.round(a.elapsed_time / 60) }])
  }

  const out: MonthData = {}
  for (const [key, rides] of byDay) {
    const cur: DayEntry = existing[key] ?? emptyDay(key)
    if (cur.absence || cur.homeOffice) continue
    const morning = rides.filter(r => r.endMin >= RULES.morningFrom && r.endMin <= RULES.morningTo && r.endMin < 1440)
      .sort((a, b) => a.endMin - b.endMin)[0]
    const evening = rides.filter(r => r.startMin >= RULES.eveningFrom && r.startMin <= RULES.eveningTo)
      .sort((a, b) => a.startMin - b.startMin)[0]

    const next = { ...cur }
    if (!cur.start && morning) next.start = hhmm(morning.endMin)
    if (!cur.end && evening) {
      const s = toMin(next.start)
      if (s === null || evening.startMin > s) next.end = hhmm(evening.startMin)
    }
    if (next.start !== cur.start || next.end !== cur.end) out[key] = next
  }
  return out
}

/** Human-readable reason per cycling ride, for the sync message. */
export function explainRides(acts: StravaActivity[], existing: MonthData): string[] {
  const out: string[] = []
  for (const a of acts) {
    if (!CYCLING.has(a.sport_type ?? a.type ?? '')) continue
    const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(a.start_date_local)
    if (!m) continue
    const [y, mo, d, h, mi] = m.slice(1).map(Number)
    const names = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
    const wd = new Date(Date.UTC(y, mo - 1, d)).getUTCDay()
    const s = h * 60 + mi, e = s + Math.round(a.elapsed_time / 60)
    const cur = existing[dateKey(y, mo - 1, d)]
    let why: string
    if (wd === 0 || wd === 6) why = 'weekend'
    else if (cur?.absence || cur?.homeOffice) why = 'day is absence/home office'
    else if (e >= RULES.morningFrom && e <= RULES.morningTo) why = cur?.start ? `start already set (${cur.start})` : `-> start ${hhmm(e)}`
    else if (s >= RULES.eveningFrom && s <= RULES.eveningTo) why = cur?.end ? `end already set (${cur.end})` : `-> end ${hhmm(s)}`
    else why = 'outside time windows'
    out.push(`${pad(d)}.${pad(mo)} ${names[wd]} ${hhmm(s)}-${hhmm(e % 1440)}: ${why}`)
  }
  return out
}
