import { useCallback, useEffect, useMemo, useState } from 'react'
import { buildTimesheet, exportFileName, MONTHS } from './lib/exportXlsx'
import { saveAndShare } from './lib/share'
import { connectStrava, disconnectStrava, fetchMonthActivities, isConnected, loadStravaConfig, saveStravaConfig, type StravaConfig } from './lib/strava'
import { clearGarminToken, fetchGarminMonth, loadGarminKey, saveGarminKey } from './lib/garmin'
import { applyStravaRules, explainRides, type StravaActivity } from './lib/stravaRules'
import { loadMonth, loadSettings, saveMonth, saveSettings } from './lib/storage'
import { breakMinutes, dateKey, daysInMonth, fmtHM, monthStats, netMinutes, nowHHmm, todayKey } from './lib/time'
import { ABSENCES, emptyDay, MAX_BREAKS, type Absence, type DayEntry, type MonthData, type Settings } from './lib/types'

const WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const btn = 'rounded-xl px-4 py-3 font-semibold active:opacity-70 disabled:opacity-40'
const input = 'w-full rounded-lg border border-gray-300 bg-white px-3 py-2'

export default function App() {
  const now = new Date()
  const [year, setYear] = useState(now.getFullYear())
  const [month, setMonth] = useState(now.getMonth())
  const [data, setData] = useState<MonthData>({})
  const [settings, setSettings] = useState<Settings>({ employee: '', manager: '' })
  const [tab, setTab] = useState<'today' | 'month'>('today')
  const [editing, setEditing] = useState<string | null>(null)
  const [showSettings, setShowSettings] = useState(false)
  const [msg, setMsg] = useState('')
  const [tick, setTick] = useState(0)

  useEffect(() => { loadSettings().then(setSettings) }, [])
  useEffect(() => { loadMonth(year, month).then(setData) }, [year, month])
  useEffect(() => { const t = setInterval(() => setTick(x => x + 1), 30000); return () => clearInterval(t) }, [])

  const today = todayKey()
  const todayInView = today.startsWith(dateKey(year, month, 1).slice(0, 7))

  const update = useCallback((key: string, e: DayEntry) => {
    setData(prev => {
      const next = { ...prev, [key]: e }
      saveMonth(year, month, next)
      return next
    })
  }, [year, month])

  const stats = useMemo(() => monthStats(Object.values(data)), [data])

  const shift = (d: number) => {
    const m = month + d
    setYear(year + Math.floor(m / 12)); setMonth(((m % 12) + 12) % 12)
  }

  async function doExport() {
    try {
      setMsg('Creating Excel file…')
      const tpl = await (await fetch('template.xlsx')).arrayBuffer()
      const bytes = await buildTimesheet(tpl, year, month, data, settings)
      await saveAndShare(exportFileName(year, month), bytes)
      setMsg('')
    } catch (err) {
      setMsg(`Export failed: ${err instanceof Error ? err.message : String(err)}`)
    }
  }

  /** Fetches the month's activities from every connected source. */
  async function collect(y: number, m0: number) {
    const [strava, garmin] = await Promise.all([isConnected(), loadGarminKey()])
    const acts: StravaActivity[] = []
    const errors: string[] = []
    const info: string[] = []
    if (strava) try {
      const st = await fetchMonthActivities(y, m0)
      acts.push(...st)
      info.push(`Strava: ${st.length} activities`)
    } catch (e) { errors.push(`Strava: ${e instanceof Error ? e.message : e}`) }
    if (garmin) try {
      const g = await fetchGarminMonth(y, m0)
      acts.push(...g.acts)
      info.push(`Garmin: ${g.total} activities, ${g.acts.length} cycling${g.total ? ` (types: ${g.types.join(', ')})` : ''}`)
    } catch (e) { errors.push(`Garmin: ${e instanceof Error ? e.message : e}`) }
    return { configured: strava || !!garmin, acts, errors, info }
  }

  const syncStrava = useCallback(async (silent = false) => {
    try {
      if (!silent) setMsg('Syncing activities…')
      const { configured, acts, errors, info } = await collect(year, month)
      if (!configured) { if (!silent) setMsg('Connect Strava or add a Garmin key in Settings first'); return }
      if (errors.length && !acts.length) throw new Error(errors.join('; '))
      const existingMonth = await loadMonth(year, month)
      const changes = applyStravaRules(acts, existingMonth)
      const why = explainRides(acts, existingMonth).slice(0, 10)
      const n = Object.keys(changes).length
      if (n) setData(prev => { const next = { ...prev, ...changes }; saveMonth(year, month, next); return next })
      setMsg(silent ? '' : [[n ? `Updated ${n} day(s)` : 'Nothing new', ...info, ...errors].join(' | '), ...why].join('\n'))
    } catch (err) {
      if (!silent) setMsg(`Sync failed: ${err instanceof Error ? err.message : String(err)}`)
    }
  }, [year, month])

  /** Sync a single day: returns the entry with start/end filled in (empty fields only) and a note. */
  async function syncDay(cur: DayEntry): Promise<{ entry: DayEntry; note: string }> {
    try {
      const [y, m] = cur.date.split('-').map(Number)
      const { configured, acts, errors } = await collect(y, m - 1)
      if (!configured) return { entry: cur, note: 'Connect Strava or add a Garmin key in Settings first' }
      const dayActs = acts.filter(a => a.start_date_local.startsWith(cur.date))
      const changes = applyStravaRules(dayActs, { [cur.date]: cur })
      const entry = changes[cur.date] ?? cur
      const lines = explainRides(dayActs, { [cur.date]: cur })
      return {
        entry,
        note: [changes[cur.date] ? 'Filled from activities.' : 'Nothing to fill in.',
          ...(lines.length ? lines : ['No cycling rides found on this day.']), ...errors].join('\n'),
      }
    } catch (err) {
      return { entry: cur, note: `Sync failed: ${err instanceof Error ? err.message : String(err)}` }
    }
  }

  // Silent sync when the app opens / the month changes.
  useEffect(() => { void syncStrava(true) }, [syncStrava])

  return (
    <div className="mx-auto flex h-full max-w-xl flex-col" data-tick={tick}>
      <header className="flex items-center justify-between bg-slate-800 px-3 pb-3 pt-[max(env(safe-area-inset-top),12px)] text-white">
        <button className="px-3 py-1 text-xl" onClick={() => shift(-1)}>‹</button>
        <div className="text-center">
          <div className="text-lg font-bold">{MONTHS[month]} {year}</div>
          <div className="text-xs opacity-80">Total net: {fmtHM(stats.total)} h</div>
          <div className="text-xs opacity-80">
            Ø {fmtHM(stats.avg)} h/day · Max {fmtHM(stats.max)} h{stats.maxDate ? ` (${stats.maxDate.slice(8)}.)` : ''} · {stats.days} days
          </div>
        </div>
        <div className="flex">
          <button className="px-3 py-1 text-xl" onClick={() => shift(1)}>›</button>
          <button className="px-2 py-1 text-lg" onClick={() => setShowSettings(true)}>⚙</button>
        </div>
      </header>

      <main className="flex-1 overflow-y-auto p-3">
        {tab === 'today'
          ? <TodayView entry={data[today] ?? emptyDay(today)} inView={todayInView}
              onChange={e => update(today, e)} onEdit={() => setEditing(today)} />
          : <MonthView year={year} month={month} data={data} onEdit={setEditing} onSync={() => syncStrava(false)} />}
      </main>

      {msg && <div className="whitespace-pre-line bg-amber-100 px-3 py-2 text-sm">{msg}</div>}
      <footer className="flex gap-2 border-t bg-white p-2 pb-[max(env(safe-area-inset-bottom),8px)]">
        <button className={`${btn} flex-1 ${tab === 'today' ? 'bg-slate-800 text-white' : 'bg-gray-200'}`} onClick={() => setTab('today')}>Today</button>
        <button className={`${btn} flex-1 ${tab === 'month' ? 'bg-slate-800 text-white' : 'bg-gray-200'}`} onClick={() => setTab('month')}>Month</button>
        <button className={`${btn} flex-1 bg-green-600 text-white`} onClick={doExport}>Excel</button>
      </footer>

      {editing && (
        <DayEditor entry={data[editing] ?? emptyDay(editing)} onSync={syncDay}
          onSave={e => { update(editing, e); setEditing(null) }} onClose={() => setEditing(null)} />
      )}
      {showSettings && (
        <SettingsDialog settings={settings} onClose={() => setShowSettings(false)}
          onSave={s => { setSettings(s); saveSettings(s); setShowSettings(false) }} />
      )}
    </div>
  )
}

function TodayView({ entry, inView, onChange, onEdit }: {
  entry: DayEntry; inView: boolean; onChange: (e: DayEntry) => void; onEdit: () => void
}) {
  if (!inView) return <p className="mt-10 text-center text-gray-500">Switch to the current month to use the clock buttons, or edit days in the Month tab.</p>
  const openBreak = entry.breaks.length > 0 && !entry.breaks[entry.breaks.length - 1].end
  const working = !!entry.start && !entry.end
  const net = netMinutes(entry)

  const startWork = () => onChange({ ...entry, start: nowHHmm(), end: '' })
  const endWork = () => onChange({ ...entry, end: nowHHmm() })
  const toggleBreak = () => {
    if (openBreak) {
      const b = entry.breaks.slice(); b[b.length - 1] = { ...b[b.length - 1], end: nowHHmm() }
      onChange({ ...entry, breaks: b })
    } else onChange({ ...entry, breaks: [...entry.breaks, { start: nowHHmm(), end: '' }] })
  }
  const canBreak = working && (openBreak || entry.breaks.length < MAX_BREAKS)

  const status = !entry.start ? 'Not started' : entry.end ? 'Work finished' : openBreak ? 'On break' : 'Working'
  return (
    <div className="space-y-4">
      <div className="rounded-2xl bg-white p-5 text-center shadow">
        <div className="text-sm text-gray-500">{status}</div>
        <div className="my-1 text-4xl font-bold">{net !== null ? fmtHM(net) : entry.start ? `since ${entry.start}` : '–'}</div>
        <div className="text-sm text-gray-500">
          {entry.start && `Start ${entry.start}`}{entry.end && ` · End ${entry.end}`}
          {breakMinutes(entry) > 0 && ` · Breaks ${fmtHM(breakMinutes(entry))}`}
        </div>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <button className={`${btn} bg-green-600 py-6 text-xl text-white`} disabled={working} onClick={startWork}>Start</button>
        <button className={`${btn} bg-red-600 py-6 text-xl text-white`} disabled={!working || openBreak} onClick={endWork}>End</button>
      </div>
      <button className={`${btn} w-full bg-blue-600 text-white`} disabled={!canBreak} onClick={toggleBreak}>
        {openBreak ? 'End break' : 'Start break'}
      </button>
      <button className={`${btn} w-full bg-gray-200`} onClick={onEdit}>Edit today</button>
    </div>
  )
}

function MonthView({ year, month, data, onEdit, onSync }: {
  year: number; month: number; data: MonthData; onEdit: (k: string) => void; onSync: () => void
}) {
  const today = todayKey()
  return (<>
    <button className={`${btn} mb-3 w-full bg-orange-500 text-white`} onClick={onSync}>Sync Strava / Garmin</button>
    <ul className="divide-y rounded-xl bg-white shadow">
      {Array.from({ length: daysInMonth(year, month) }, (_, i) => {
        const key = dateKey(year, month, i + 1)
        const e = data[key]
        const wd = new Date(year, month, i + 1).getDay()
        const net = e ? netMinutes(e) : null
        return (
          <li key={key} onClick={() => onEdit(key)}
            className={`flex items-center gap-3 px-3 py-2 active:bg-gray-100 ${key === today ? 'bg-blue-50' : ''} ${wd === 0 || wd === 6 ? 'text-gray-500' : ''}`}>
            <div className="w-14 shrink-0 text-sm"><b>{String(i + 1).padStart(2, '0')}</b> {WD[wd]}</div>
            <div className="flex-1 text-sm">
              {e?.absence ? <span className="rounded bg-amber-100 px-2 py-0.5">{e.absence}</span>
                : e?.start ? `${e.start} – ${e.end || '…'}${breakMinutes(e) ? ` (−${fmtHM(breakMinutes(e))})` : ''}` : ''}
            </div>
            <div className="w-14 text-right font-mono text-sm">{net !== null ? fmtHM(net) : ''}</div>
          </li>
        )
      })}
    </ul>
  </>)
}

function Modal({ title, children, onClose }: { title: string; children: React.ReactNode; onClose: () => void }) {
  return (
    <div className="fixed inset-0 z-10 flex items-end bg-black/50 sm:items-center sm:justify-center" onClick={onClose}>
      <div className="max-h-[92%] w-full max-w-xl overflow-y-auto rounded-t-2xl bg-gray-50 p-4 sm:rounded-2xl" onClick={e => e.stopPropagation()}>
        <h2 className="mb-3 text-lg font-bold">{title}</h2>
        {children}
      </div>
    </div>
  )
}

function DayEditor({ entry, onSave, onClose, onSync }: {
  entry: DayEntry; onSave: (e: DayEntry) => void; onClose: () => void
  onSync: (e: DayEntry) => Promise<{ entry: DayEntry; note: string }>
}) {
  const [syncNote, setSyncNote] = useState('')
  const [syncing, setSyncing] = useState(false)
  const [e, setE] = useState<DayEntry>(() => ({ ...entry, breaks: entry.breaks.map(b => ({ ...b })) }))
  const setBreak = (i: number, k: 'start' | 'end', v: string) =>
    setE(p => { const b = p.breaks.map(x => ({ ...x })); b[i][k] = v; return { ...p, breaks: b } })
  const time = (label: string, v: string, set: (v: string) => void) => (
    <label className="block text-sm">{label}
      <input type="time" className={input} value={v} onChange={ev => set(ev.target.value)} /></label>
  )
  const net = netMinutes(e)
  return (
    <Modal title={entry.date} onClose={onClose}>
      <div className="space-y-3">
        <label className="block text-sm">Absence
          <select className={input} value={e.absence} onChange={ev => setE({ ...e, absence: ev.target.value as Absence })}>
            <option value="">– none –</option>
            {ABSENCES.map(a => <option key={a}>{a}</option>)}
          </select></label>
        <div className="grid grid-cols-2 gap-3">
          {time('Work start', e.start, v => setE({ ...e, start: v }))}
          {time('Work end', e.end, v => setE({ ...e, end: v }))}
        </div>
        {Array.from({ length: Math.min(MAX_BREAKS, e.breaks.length + 1) }, (_, i) => (
          <div key={i} className="grid grid-cols-2 gap-3">
            {time(`Break ${i + 1} start`, e.breaks[i]?.start ?? '', v => i < e.breaks.length ? setBreak(i, 'start', v) : setE({ ...e, breaks: [...e.breaks, { start: v, end: '' }] }))}
            {time(`Break ${i + 1} end`, e.breaks[i]?.end ?? '', v => i < e.breaks.length ? setBreak(i, 'end', v) : setE({ ...e, breaks: [...e.breaks, { start: '', end: v }] }))}
          </div>
        ))}
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" className="h-5 w-5" checked={!!e.homeOffice} onChange={ev => setE({ ...e, homeOffice: ev.target.checked })} />
          Home office (no Strava for this day)</label>
        <label className="block text-sm">Comment
          <input className={input} value={e.comment} onChange={ev => setE({ ...e, comment: ev.target.value })} /></label>
        <button className={`${btn} w-full bg-orange-500 text-white`} disabled={syncing} onClick={async () => {
          setSyncing(true); setSyncNote('Syncing…')
          const r = await onSync(e)
          setE(r.entry); setSyncNote(r.note); setSyncing(false)
        }}>Fill from Strava / Garmin</button>
        {syncNote && <div className="whitespace-pre-line rounded bg-amber-100 p-2 text-xs">{syncNote}</div>}
        <div className="text-sm text-gray-600">Net: {net !== null ? `${fmtHM(net)} h` : '–'}</div>
        <div className="flex gap-2">
          <button className={`${btn} flex-1 bg-gray-200`} onClick={onClose}>Cancel</button>
          <button className={`${btn} flex-1 bg-slate-800 text-white`}
            onClick={() => onSave({ ...e, breaks: e.breaks.filter(b => b.start || b.end) })}>Save</button>
        </div>
      </div>
    </Modal>
  )
}

function SettingsDialog({ settings, onSave, onClose }: { settings: Settings; onSave: (s: Settings) => void; onClose: () => void }) {
  const [s, setS] = useState(settings)
  const [sc, setSc] = useState<StravaConfig>({ clientId: '', clientSecret: '' })
  const [connected, setConnected] = useState(false)
  const [note, setNote] = useState('')
  const [gKey, setGKey] = useState('')
  useEffect(() => { loadStravaConfig().then(setSc); isConnected().then(setConnected); loadGarminKey().then(setGKey) }, [])
  async function connect() {
    try { await saveStravaConfig(sc); setNote('Opening Strava…'); await connectStrava(); setConnected(true); setNote('Connected.') }
    catch (e) { setNote(e instanceof Error ? e.message : String(e)) }
  }
  return (
    <Modal title="Settings" onClose={onClose}>
      <div className="space-y-3">
        <label className="block text-sm">Employee name
          <input className={input} value={s.employee} onChange={ev => setS({ ...s, employee: ev.target.value })} /></label>
        <label className="block text-sm">Manager
          <input className={input} value={s.manager} onChange={ev => setS({ ...s, manager: ev.target.value })} /></label>
        <div className="space-y-2 rounded-lg border border-orange-300 bg-orange-50 p-3">
          <div className="text-sm font-semibold">Strava {connected ? '✓ connected' : '(not connected)'}</div>
          <input className={input} placeholder="Client ID" inputMode="numeric" value={sc.clientId} onChange={ev => setSc({ ...sc, clientId: ev.target.value.trim() })} />
          <input className={input} placeholder="Client secret" type="password" value={sc.clientSecret} onChange={ev => setSc({ ...sc, clientSecret: ev.target.value.trim() })} />
          <div className="flex gap-2">
            <button className={`${btn} flex-1 bg-orange-500 text-white`} onClick={connect}>{connected ? 'Reconnect' : 'Connect'}</button>
            {connected && <button className={`${btn} flex-1 bg-gray-200`} onClick={async () => { await disconnectStrava(); setConnected(false) }}>Disconnect</button>}
          </div>
          {note && <div className="text-xs text-gray-700">{note}</div>}
        </div>
        <div className="space-y-2 rounded-lg border border-sky-300 bg-sky-50 p-3">
          <div className="text-sm font-semibold">Garmin Connect (Personal API key)</div>
          <input className={input} placeholder="API key from connect.garmin.com" type="password" value={gKey} onChange={ev => setGKey(ev.target.value.trim())} />
          <div className="text-xs text-gray-600">Create it at connect.garmin.com/app/settings/personalApiToken. Saved with the Save button.</div>
        </div>
        <div className="flex gap-2">
          <button className={`${btn} flex-1 bg-gray-200`} onClick={onClose}>Cancel</button>
          <button className={`${btn} flex-1 bg-slate-800 text-white`} onClick={async () => { await saveGarminKey(gKey); clearGarminToken(); onSave(s) }}>Save</button>
        </div>
      </div>
    </Modal>
  )
}
