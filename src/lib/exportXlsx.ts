import JSZip from 'jszip'
import type { MonthData, Settings } from './types'
import { breakMinutes, daysInMonth, dateKey, netMinutes, toMin } from './time'

/**
 * Fills the original Excel template by patching its sheet XML directly, so
 * styles, conditional formatting, data validations, print setup and footer
 * stay byte-for-byte what the template has.
 */

export const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July',
  'August', 'September', 'October', 'November', 'December']

const NS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
const FIRST_ROW = 8
const LAST_ROW = 38 // 31 day rows
const COLS = 'ABCDEFGHIJKLMN'.split('')

/** Excel serial for a calendar date (1900 date system). */
export function excelSerial(y: number, m0: number, d: number): number {
  return Math.round((Date.UTC(y, m0, d) - Date.UTC(1899, 11, 30)) / 86400000)
}

const fDay = (n: number) =>
  `IF(A${n}="","",CHOOSE(WEEKDAY(A${n},2),"Mon","Tue","Wed","Thu","Fri","Sat","Sun"))`
const brk = (n: number) =>
  `IF(AND(F${n}<>"",G${n}<>""),MOD(G${n}-F${n},1),0)+IF(AND(H${n}<>"",I${n}<>""),MOD(I${n}-H${n},1),0)+IF(AND(J${n}<>"",K${n}<>""),MOD(K${n}-J${n},1),0)`
const fBreaks = (n: number) => `IF(A${n}="","",IF(${brk(n)}=0,"",${brk(n)}))`
const fNet = (n: number) => `IF(OR(A${n}="",D${n}="",E${n}=""),"",MAX(0,MOD(E${n}-D${n},1)-N(L${n})))`

type CellVal =
  | { kind: 'empty' }
  | { kind: 'num'; v: number }
  | { kind: 'text'; v: string }
  | { kind: 'formula'; f: string; v: number | string }

function writeCell(row: Element, ref: string, val: CellVal) {
  let c = Array.from(row.children).find(e => e.getAttribute('r') === ref)
  if (!c) {
    c = row.ownerDocument.createElementNS(NS, 'c')
    c.setAttribute('r', ref)
    row.appendChild(c)
  }
  while (c.firstChild) c.removeChild(c.firstChild)
  c.removeAttribute('t')
  const doc = row.ownerDocument
  const el = (n: string, text?: string) => {
    const e = doc.createElementNS(NS, n)
    if (text !== undefined) e.textContent = text
    return e
  }
  switch (val.kind) {
    case 'empty': break
    case 'num': c.appendChild(el('v', String(val.v))); break
    case 'text': {
      c.setAttribute('t', 'inlineStr')
      const is = el('is'); const t = el('t', val.v)
      if (val.v !== val.v.trim()) t.setAttribute('xml:space', 'preserve')
      is.appendChild(t); c.appendChild(is); break
    }
    case 'formula':
      c.appendChild(el('f', val.f))
      if (typeof val.v === 'string') c.setAttribute('t', 'str')
      c.appendChild(el('v', String(val.v)))
  }
}

const frac = (min: number) => +(min / 1440).toFixed(8)

export async function buildTimesheet(
  template: ArrayBuffer | Uint8Array,
  year: number,
  month0: number,
  data: MonthData,
  settings: Settings,
): Promise<Uint8Array> {
  const zip = await JSZip.loadAsync(template)
  const sheetPath = 'xl/worksheets/sheet1.xml'
  const doc = new DOMParser().parseFromString(await zip.file(sheetPath)!.async('string'), 'application/xml')
  const rows = new Map<number, Element>()
  for (const r of Array.from(doc.getElementsByTagNameNS(NS, 'row'))) rows.set(+r.getAttribute('r')!, r)
  const cell = (r: number, col: string, v: CellVal) => writeCell(rows.get(r)!, `${col}${r}`, v)

  cell(3, 'C', { kind: 'text', v: settings.employee })
  cell(4, 'C', { kind: 'text', v: settings.manager })
  cell(3, 'I', { kind: 'text', v: MONTHS[month0] })
  cell(4, 'I', { kind: 'num', v: year })

  const nDays = daysInMonth(year, month0)
  for (let r = FIRST_ROW; r <= LAST_ROW; r++) {
    const day = r - FIRST_ROW + 1
    const inMonth = day <= nDays
    const e = inMonth ? data[dateKey(year, month0, day)] : undefined
    const wd = inMonth ? new Date(year, month0, day).getDay() : 0 // 0 = Sun
    const names = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

    cell(r, 'A', inMonth ? { kind: 'num', v: excelSerial(year, month0, day) } : { kind: 'empty' })
    cell(r, 'B', { kind: 'formula', f: fDay(r), v: inMonth ? names[wd] : '' })
    cell(r, 'C', e?.absence ? { kind: 'text', v: e.absence } : { kind: 'empty' })

    const times = [e?.start, e?.end]
    for (let i = 0; i < 3; i++) times.push(e?.breaks[i]?.start, e?.breaks[i]?.end)
    times.forEach((t, i) => {
      const m = t ? toMin(t) : null
      cell(r, COLS[3 + i], m === null ? { kind: 'empty' } : { kind: 'num', v: frac(m) })
    })

    const bm = e ? breakMinutes(e) : 0
    const nm = e ? netMinutes(e) : null
    cell(r, 'L', { kind: 'formula', f: fBreaks(r), v: inMonth && bm > 0 ? frac(bm) : '' })
    cell(r, 'M', { kind: 'formula', f: fNet(r), v: inMonth && nm !== null ? frac(nm) : '' })
    const note = [e?.homeOffice ? 'Home office' : '', e?.comment ?? ''].filter(Boolean).join(' – ')
    cell(r, 'N', note ? { kind: 'text', v: note } : { kind: 'empty' })
  }

  // Scroll back to the top of the day list (template was saved scrolled down).
  doc.getElementsByTagNameNS(NS, 'pane')[0]?.setAttribute('topLeftCell', 'C8')
  zip.file(sheetPath, new XMLSerializer().serializeToString(doc))

  // Drop the calc chain (it no longer matches) and ask Excel to recalculate on open.
  zip.remove('xl/calcChain.xml')
  const relsPath = 'xl/_rels/workbook.xml.rels'
  zip.file(relsPath, (await zip.file(relsPath)!.async('string'))
    .replace(/<Relationship [^>]*calcChain[^>]*\/>/, ''))
  const ctPath = '[Content_Types].xml'
  zip.file(ctPath, (await zip.file(ctPath)!.async('string'))
    .replace(/<Override [^>]*calcChain[^>]*\/>/, ''))
  const wbPath = 'xl/workbook.xml'
  zip.file(wbPath, (await zip.file(wbPath)!.async('string'))
    .replace(/<calcPr [^>]*\/>/, '<calcPr calcId="191029" fullCalcOnLoad="1"/>'))

  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' })
}

export const exportFileName = (y: number, m0: number) =>
  `Arbeitszeiterfassung_${y}-${String(m0 + 1).padStart(2, '0')}.xlsx`
