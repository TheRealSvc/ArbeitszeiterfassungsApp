import { readFileSync, writeFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import JSZip from 'jszip'
import { buildTimesheet, excelSerial } from './exportXlsx'
import { emptyDay } from './types'
import { netMinutes } from './time'

const tpl = readFileSync('public/template.xlsx')

describe('excelSerial', () => {
  it('matches the template (2026-12-01 = 46357)', () => expect(excelSerial(2026, 11, 1)).toBe(46357))
})

describe('netMinutes', () => {
  it('subtracts breaks', () => {
    const e = { ...emptyDay('2026-02-02'), start: '08:00', end: '17:30',
      breaks: [{ start: '12:00', end: '12:30' }, { start: '15:00', end: '15:15' }] }
    expect(netMinutes(e)).toBe(9 * 60 + 30 - 45)
  })
})

describe('buildTimesheet', () => {
  it('fills February 2026 and blanks days 29-31', async () => {
    const data = {
      '2026-02-02': { ...emptyDay('2026-02-02'), start: '08:00', end: '17:30',
        breaks: [{ start: '12:00', end: '12:30' }], comment: 'Test & <co>' },
      '2026-02-03': { ...emptyDay('2026-02-03'), absence: 'Vacation' as const },
    }
    const out = await buildTimesheet(tpl, 2026, 1, data, { employee: 'A B', manager: 'C D' })
    writeFileSync(process.env.TEMP_XLSX ?? 'out-test.xlsx', out)
    const z = await JSZip.loadAsync(out)
    const xml = await z.file('xl/worksheets/sheet1.xml')!.async('string')
    expect(xml).toContain('February')
    expect(xml).toContain('Test &amp; &lt;co&gt;')
    expect(xml).toContain('<v>46055</v>') // 2026-02-02
    expect(xml).toMatch(/r="A36"[^>]*\/>|r="A36"[^>]*><\/c>/) // day 29 empty
    expect(xml).toContain('x14:dataValidation') // extLst preserved
    expect(z.file('xl/calcChain.xml')).toBeNull()
  })
})

import { monthStats } from './time'
describe('monthStats', () => {
  it('averages over worked days and finds the longest day', () => {
    const d = (date: string, start: string, end: string) => ({ ...emptyDay(date), start, end })
    const s = monthStats([d('2026-02-02', '08:00', '16:00'), d('2026-02-03', '08:00', '18:00'), emptyDay('2026-02-04')])
    expect(s).toMatchObject({ days: 2, total: 1080, avg: 540, max: 600, maxDate: '2026-02-03' })
  })
})
