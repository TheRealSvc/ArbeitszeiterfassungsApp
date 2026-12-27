import { App } from '@capacitor/app'
import { Browser } from '@capacitor/browser'
import { CapacitorHttp, Capacitor } from '@capacitor/core'
import { Preferences } from '@capacitor/preferences'
import { daysInMonth } from './time'
import type { StravaActivity } from './stravaRules'

export interface StravaConfig { clientId: string; clientSecret: string }
interface Tokens { access: string; refresh: string; expiresAt: number } // expiresAt: epoch seconds

const REDIRECT = 'arbeitszeit://strava/callback'
const get = async <T,>(key: string): Promise<T | null> => {
  const { value } = await Preferences.get({ key }); return value ? (JSON.parse(value) as T) : null
}
const put = (key: string, v: unknown) => Preferences.set({ key, value: JSON.stringify(v) })

export const loadStravaConfig = async (): Promise<StravaConfig> =>
  (await get<StravaConfig>('strava-config')) ?? { clientId: '', clientSecret: '' }
export const saveStravaConfig = (c: StravaConfig) => put('strava-config', c)
export const isConnected = async () => !!(await get<Tokens>('strava-tokens'))
export const disconnectStrava = () => Preferences.remove({ key: 'strava-tokens' })

async function tokenRequest(body: Record<string, string>): Promise<Tokens> {
  const r = await CapacitorHttp.post({
    url: 'https://www.strava.com/oauth/token',
    headers: { 'Content-Type': 'application/json' },
    data: body,
  })
  if (r.status !== 200) throw new Error(`Strava token error ${r.status}`)
  const j = r.data as { access_token: string; refresh_token: string; expires_at: number }
  return { access: j.access_token, refresh: j.refresh_token, expiresAt: j.expires_at }
}

/** Opens Strava's consent page and resolves once the app is re-opened with the code. */
export async function connectStrava(): Promise<void> {
  const cfg = await loadStravaConfig()
  if (!cfg.clientId || !cfg.clientSecret) throw new Error('Enter Strava client ID and secret first')
  if (!Capacitor.isNativePlatform()) throw new Error('Strava login works in the Android app only')
  const code = await new Promise<string>((resolve, reject) => {
    const sub = App.addListener('appUrlOpen', async ({ url }) => {
      if (!url.startsWith(REDIRECT)) return
      ;(await sub).remove()
      await Browser.close().catch(() => {})
      const q = new URL(url).searchParams
      const c = q.get('code')
      c && q.get('scope')?.includes('activity:read') !== false ? resolve(c) : reject(new Error('Strava access was denied'))
    })
    Browser.open({
      url: 'https://www.strava.com/oauth/mobile/authorize?' + new URLSearchParams({
        client_id: cfg.clientId, redirect_uri: REDIRECT, response_type: 'code',
        approval_prompt: 'auto', scope: 'activity:read_all',
      }),
    })
  })
  const t = await tokenRequest({
    client_id: cfg.clientId, client_secret: cfg.clientSecret, code, grant_type: 'authorization_code',
  })
  await put('strava-tokens', t)
}

async function accessToken(): Promise<string> {
  let t = await get<Tokens>('strava-tokens')
  if (!t) throw new Error('Strava not connected')
  if (t.expiresAt < Date.now() / 1000 + 60) {
    const cfg = await loadStravaConfig()
    t = await tokenRequest({
      client_id: cfg.clientId, client_secret: cfg.clientSecret,
      grant_type: 'refresh_token', refresh_token: t.refresh,
    })
    await put('strava-tokens', t)
  }
  return t.access
}

/** All activities of a month (padded by a day each side to cover timezone offsets). */
export async function fetchMonthActivities(year: number, month0: number): Promise<StravaActivity[]> {
  const token = await accessToken()
  const after = Date.UTC(year, month0, 1) / 1000 - 86400
  const before = Date.UTC(year, month0, daysInMonth(year, month0) + 1) / 1000 + 86400
  const all: StravaActivity[] = []
  for (let page = 1; page <= 5; page++) {
    const r = await CapacitorHttp.get({
      url: 'https://www.strava.com/api/v3/athlete/activities',
      headers: { Authorization: `Bearer ${token}` },
      params: { after: String(after), before: String(before), per_page: '100', page: String(page) },
    })
    if (r.status !== 200) throw new Error(`Strava API error ${r.status}`)
    const items = r.data as StravaActivity[]
    all.push(...items)
    if (items.length < 100) break
  }
  return all
}
