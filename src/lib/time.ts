import type { DayEntry } from './types'

/** 'HH:mm' -> minutes since midnight, or null when empty/invalid. */
export function toMin(s: string): number | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(s.trim())
  if (!m) return null
  const h = +m[1], mi = +m[2]
  return h < 24 && mi < 60 ? h * 60 + mi : null
}

export function fmtHM(min: number): string {
  const h = Math.floor(min / 60), m = min % 60
  return `${h}:${String(m).padStart(2, '0')}`
}

export function nowHHmm(d = new Date()): string {
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

// Same semantics as the template: MOD(end - start, 1), so overnight spans wrap.
const span = (a: number, b: number) => (((b - a) % 1440) + 1440) % 1440

export function breakMinutes(e: DayEntry): number {
  let t = 0
  for (const b of e.breaks) {
    const s = toMin(b.start), f = toMin(b.end)
    if (s !== null && f !== null) t += span(s, f)
  }
  return t
}

/** Net working minutes, or null if start/end not both set. */
export function netMinutes(e: DayEntry): number | null {
  const s = toMin(e.start), f = toMin(e.end)
  if (s === null || f === null) return null
  return Math.max(0, span(s, f) - breakMinutes(e))
}

export const pad = (n: number) => String(n).padStart(2, '0')
export const dateKey = (y: number, m0: number, d: number) => `${y}-${pad(m0 + 1)}-${pad(d)}`
export const daysInMonth = (y: number, m0: number) => new Date(y, m0 + 1, 0).getDate()
export const todayKey = (d = new Date()) => dateKey(d.getFullYear(), d.getMonth(), d.getDate())

/** Net-hours statistics over the days of a month that have a complete work time. */
export function monthStats(entries: DayEntry[]): { days: number; total: number; avg: number; max: number; maxDate: string } {
  let days = 0, total = 0, max = 0, maxDate = ''
  for (const e of entries) {
    const n = netMinutes(e)
    if (n === null || n <= 0) continue
    days++; total += n
    if (n > max) { max = n; maxDate = e.date }
  }
  return { days, total, avg: days ? Math.round(total / days) : 0, max, maxDate }
}
