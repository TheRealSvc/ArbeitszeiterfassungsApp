import { CapacitorHttp } from '@capacitor/core'
import { Preferences } from '@capacitor/preferences'
import { dateKey } from './time'
import type { StravaActivity } from './stravaRules'

/**
 * Garmin Connect Personal API (personal, non-commercial use only).
 * The user creates an API key at connect.garmin.com/app/settings/personalApiToken;
 * it is exchanged for a 24 h bearer token (raw JWT text, not JSON).
 */
const BASE = 'https://personal.connectapi.garmin.com'

export const loadGarminKey = async () => (await Preferences.get({ key: 'garmin-key' })).value ?? ''
export const saveGarminKey = (k: string) =>
  k ? Preferences.set({ key: 'garmin-key', value: k }) : Preferences.remove({ key: 'garmin-key' })

let cached: { token: string; exp: number } | null = null

function jwtExp(jwt: string): number {
  try {
    const b64 = jwt.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')
    return (JSON.parse(atob(b64)) as { exp: number }).exp
  } catch { return Date.now() / 1000 + 3600 }
}

async function bearer(): Promise<string> {
  if (cached && cached.exp > Date.now() / 1000 + 60) return cached.token
  const key = await loadGarminKey()
  if (!key) throw new Error('No Garmin API key')
  const r = await CapacitorHttp.post({
    url: `${BASE}/personalapitoken-service/personal-api/personal-api-key/token`,
    headers: { Authorization: `ApiKey ${key}`, Accept: '*/*' },
    responseType: 'text',
  })
  if (r.status !== 200) throw new Error(`Garmin key rejected (${r.status}) - expired or wrong key?`)
  const token = String(r.data).trim().replace(/^"|"$/g, '')
  cached = { token, exp: jwtExp(token) }
  return token
}

export const clearGarminToken = () => { cached = null }

/** Outdoor cycling type keys of Garmin Connect (indoor/virtual rides excluded on purpose). */
const CYCLING = new Set(['cycling', 'road_biking', 'mountain_biking', 'gravel_cycling', 'e_bike_fitness',
  'e_bike_mountain', 'cyclocross', 'commuting', 'recumbent_cycling', 'track_cycling', 'bmx'])

interface GarminActivity {
  activityType?: { typeKey?: string }
  startTimeLocal?: string // '2026-12-01 07:50:00'
  duration?: number
  elapsedDuration?: number
}

/** Maps Garmin activities to the shape the rules engine uses; non-cycling is dropped. */
export function toRuleActivities(list: GarminActivity[]): StravaActivity[] {
  const out: StravaActivity[] = []
  for (const a of list) {
    if (!a.activityType?.typeKey || !CYCLING.has(a.activityType.typeKey) || !a.startTimeLocal) continue
    const m = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2})/.exec(a.startTimeLocal)
    const secs = a.elapsedDuration ?? a.duration
    if (!m || typeof secs !== 'number') continue
    out.push({ sport_type: 'Ride', start_date_local: `${m[1]}T${m[2]}:00Z`, elapsed_time: secs })
  }
  return out
}

export interface GarminResult { acts: StravaActivity[]; total: number; types: string[] }

export async function fetchGarminMonth(year: number, month0: number): Promise<GarminResult> {
  const token = await bearer()
  const prev = new Date(Date.UTC(year, month0, 0)), next = new Date(Date.UTC(year, month0 + 1, 1))
  const startDate = dateKey(prev.getUTCFullYear(), prev.getUTCMonth(), prev.getUTCDate())
  const endDate = dateKey(next.getUTCFullYear(), next.getUTCMonth(), next.getUTCDate())
  const all: GarminActivity[] = []
  for (let start = 0; start < 500; start += 100) {
    const r = await CapacitorHttp.get({
      url: `${BASE}/activitylist-service/activities/search/activities`,
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
      params: { start: String(start), limit: '100', startDate, endDate },
    })
    if (r.status === 401) clearGarminToken()
    if (r.status !== 200) throw new Error(`Garmin API error ${r.status}`)
    const body = typeof r.data === 'string' ? JSON.parse(r.data) : r.data
    const items = (Array.isArray(body) ? body : Object.values(body ?? {}).find(Array.isArray)) as GarminActivity[] | undefined
    if (!items) throw new Error(`unexpected response (${Object.keys(body ?? {}).join(',') || typeof body})`)
    all.push(...items)
    if (items.length < 100) break
  }
  const types = [...new Set(all.map(a => a.activityType?.typeKey ?? '?'))]
  return { acts: toRuleActivities(all), total: all.length, types }
}
