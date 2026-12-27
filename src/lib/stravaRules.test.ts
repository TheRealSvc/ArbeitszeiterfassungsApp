import { describe, expect, it } from 'vitest'
import { applyStravaRules, type StravaActivity } from './stravaRules'
import { emptyDay } from './types'

const ride = (local: string, mins: number, type = 'Ride'): StravaActivity =>
  ({ sport_type: type, start_date_local: local + ':00Z', elapsed_time: mins * 60 })

describe('applyStravaRules', () => {
  it('morning ride end = start, evening ride start = end (Tue 2026-12-01)', () => {
    const r = applyStravaRules([ride('2026-12-01T07:50', 25), ride('2026-12-01T17:10', 30)], {})
    expect(r['2026-12-01']).toMatchObject({ start: '08:15', end: '17:10' })
  })
  it('ignores weekends, non-cycling, out-of-window and virtual rides', () => {
    const r = applyStravaRules([
      ride('2026-12-05T07:50', 25), // Saturday
      ride('2026-12-02T07:50', 25, 'Run'),
      ride('2026-12-03T10:30', 30), // ends 11:00 > 10:45
      ride('2026-12-04T07:50', 25, 'VirtualRide'),
      ride('2026-12-04T14:30', 30), // starts before 15:00
    ], {})
    expect(r).toEqual({})
  })
  it('never overwrites manual values or absences', () => {
    const ex = {
      '2026-12-01': { ...emptyDay('2026-12-01'), start: '07:00' },
      '2026-12-02': { ...emptyDay('2026-12-02'), absence: 'Vacation' as const },
    }
    const r = applyStravaRules([
      ride('2026-12-01T07:50', 25), ride('2026-12-01T17:10', 30), ride('2026-12-02T07:50', 25),
    ], ex)
    expect(r['2026-12-01']).toMatchObject({ start: '07:00', end: '17:10' })
    expect(r['2026-12-02']).toBeUndefined()
  })
})

describe('home office / absences', () => {
  it('skips home-office days and every absence type', () => {
    const ex = {
      '2026-12-01': { ...emptyDay('2026-12-01'), homeOffice: true },
      '2026-12-02': { ...emptyDay('2026-12-02'), absence: 'Sick leave' as const },
      '2026-12-03': { ...emptyDay('2026-12-03'), absence: 'Public holiday' as const },
    }
    const acts = ['01', '02', '03'].flatMap(d => [ride(`2026-12-${d}T07:50`, 25), ride(`2026-12-${d}T17:10`, 30)])
    expect(applyStravaRules(acts, ex)).toEqual({})
  })
})

describe('breaks and other fields are never touched', () => {
  it('only start/end change; breaks, comment and others stay identical', () => {
    const breaks = [{ start: '12:00', end: '12:30' }, { start: '15:00', end: '' }]
    const ex = { '2026-12-01': { ...emptyDay('2026-12-01'), breaks, comment: 'x' } }
    const r = applyStravaRules([ride('2026-12-01T07:50', 25), ride('2026-12-01T17:10', 30)], ex)
    expect(r['2026-12-01']).toEqual({ ...ex['2026-12-01'], start: '08:15', end: '17:10' })
    expect(r['2026-12-01'].breaks).toEqual([{ start: '12:00', end: '12:30' }, { start: '15:00', end: '' }])
  })
})
