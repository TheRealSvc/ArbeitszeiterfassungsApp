import { describe, expect, it } from 'vitest'
import { toRuleActivities } from './garmin'
import { applyStravaRules } from './stravaRules'

describe('garmin adapter', () => {
  it('keeps outdoor cycling, drops indoor/other, feeds the rules', () => {
    const acts = toRuleActivities([
      { activityType: { typeKey: 'cycling' }, startTimeLocal: '2026-12-01 07:50:00', elapsedDuration: 1500 },
      { activityType: { typeKey: 'indoor_cycling' }, startTimeLocal: '2026-12-02 07:50:00', duration: 1500 },
      { activityType: { typeKey: 'running' }, startTimeLocal: '2026-12-02 07:50:00', duration: 1500 },
      { activityType: { typeKey: 'road_biking' }, startTimeLocal: '2026-12-01 17:10:00', duration: 1800 },
    ])
    expect(acts).toHaveLength(2)
    expect(applyStravaRules(acts, {})['2026-12-01']).toMatchObject({ start: '08:15', end: '17:10' })
  })
})
