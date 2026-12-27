import { Preferences } from '@capacitor/preferences'
import type { MonthData, Settings } from './types'

const monthKey = (y: number, m0: number) => `month:${y}-${String(m0 + 1).padStart(2, '0')}`

export async function loadMonth(y: number, m0: number): Promise<MonthData> {
  const { value } = await Preferences.get({ key: monthKey(y, m0) })
  return value ? (JSON.parse(value) as MonthData) : {}
}

export async function saveMonth(y: number, m0: number, data: MonthData): Promise<void> {
  await Preferences.set({ key: monthKey(y, m0), value: JSON.stringify(data) })
}

const DEFAULTS: Settings = { employee: '', manager: '' }

export async function loadSettings(): Promise<Settings> {
  const { value } = await Preferences.get({ key: 'settings' })
  return value ? { ...DEFAULTS, ...(JSON.parse(value) as Partial<Settings>) } : DEFAULTS
}

export async function saveSettings(s: Settings): Promise<void> {
  await Preferences.set({ key: 'settings', value: JSON.stringify(s) })
}
