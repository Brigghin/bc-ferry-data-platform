import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react'
import { apiBaseUrl, shownFill } from './api'
import { SailingRow, formatServiceDate, type Sailing } from './SailingRow'

const weekdays = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

// serviceDate is a plain calendar date; parse in UTC so the day never shifts.
// Returns 0 = Monday ... 6 = Sunday.
function weekdayIndex(date: string): number {
  return (new Date(date).getUTCDay() + 6) % 7
}

function formatDay(date: string, options: Intl.DateTimeFormatOptions): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'UTC', ...options }).format(new Date(date))
}

const slotFormat = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'America/Vancouver',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
})

const isCancelled = (s: Sailing) => s.status === 'cancelled'
const isFull = (s: Sailing) => {
  const shown = shownFill(s)
  return !isCancelled(s) && shown !== null && shown >= 100
}

function averageFill(sailings: Sailing[]): number | null {
  const fills = sailings.filter((s) => !isCancelled(s)).map(shownFill).filter((f) => f !== null)
  return fills.length ? fills.reduce((a, b) => a + b, 0) / fills.length : null
}

const monthLabel = (month: string) => formatDay(`${month}-01`, { month: 'long', year: 'numeric' })
const pad = (n: number) => String(n).padStart(2, '0')

// Day shading, 0-2: no / some / most of the day's sailings full.
function dayStep(list: Sailing[]): number {
  const share = list.filter(isFull).length / list.length
  return share === 0 ? 0 : share < 0.5 ? 1 : 2
}

type Group = { key: string; label: string; list: Sailing[] }

// Same Intl options as App.tsx formatTime, so departure times read identically.
const departureFormat = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/Vancouver',
  hour: 'numeric',
  minute: '2-digit',
})

function groupBy(list: Sailing[], keyOf: (s: Sailing) => string | null, labelOf: (s: Sailing) => string): Group[] {
  const m = new Map<string, Sailing[]>()
  for (const s of list) {
    const k = keyOf(s)
    if (k !== null) m.set(k, [...(m.get(k) ?? []), s])
  }
  return [...m.entries()].sort(([a], [b]) => a.localeCompare(b))
    .map(([key, l]) => ({ key, label: labelOf(l[0]), list: l }))
}

const slotOf = (s: Sailing) => (s.scheduledTime ? slotFormat.format(new Date(s.scheduledTime)) : null)
const timeLabel = (s: Sailing) => departureFormat.format(new Date(s.scheduledTime ?? 0))
const fullWeekday = (s: Sailing) => formatDay(s.serviceDate, { weekday: 'long' })

// Busiest/quietest group by average car fill; groups need 2+ sailings with known fill.
function extremes(groups: Group[]) {
  const rows = groups.map((g) => ({
    label: g.label,
    avg: averageFill(g.list),
    n: g.list.filter((s) => !isCancelled(s) && shownFill(s) !== null).length,
  })).filter((r) => r.avg !== null && r.n >= 2)
  let busiest = rows[0]
  let quietest = rows[0]
  for (const r of rows) {
    if (r.avg! > busiest.avg!) busiest = r
    if (r.avg! < quietest.avg!) quietest = r
  }
  return { busiest, quietest: quietest === busiest ? undefined : quietest }
}

// Rows for a summary group, using the same table markup as the Sailings tab.
function SummaryRows({ groups }: { groups: Group[] }) {
  const rows = groups.map((g) => ({
    ...g,
    avg: averageFill(g.list),
    full: g.list.filter(isFull).length,
    cancelled: g.list.filter(isCancelled).length,
  }))
  const best = Math.max(...rows.map((r) => r.avg ?? -1))
  return (
    <div className="sailing-list scroll-list" tabIndex={0} role="region" aria-label="Departure times">
      <table className="sailing-table">
        <thead>
          <tr>
            <th scope="col">Departure</th>
            <th scope="col">Sold out</th>
            <th scope="col">Cancelled</th>
            <th scope="col" className="col-space">Car fill</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const pct = r.avg === null ? null : Math.round(r.avg)
            const level = pct === null ? 'open' : pct >= 100 ? 'full' : pct >= 80 ? 'busy' : 'open'
            return (
              <tr key={r.key} className="sailing-row">
                <td>
                  <span className="sailing-time">{r.label}</span>
                  <span className="sailing-detail">
                    {r.list.length} sailings{r.avg !== null && r.avg === best ? ' · Busiest' : ''}
                  </span>
                </td>
                <td className="sailing-arrival">{r.full}</td>
                <td className="sailing-arrival">
                  {r.cancelled > 0 ? <span className="status-cancelled">{r.cancelled}</span> : 0}
                </td>
                <td>
                  {pct !== null ? (
                    <span className="sailing-capacity">
                      <span className="capacity-label">{`${pct}%`}</span>
                      <span className="capacity-meter">
                        <span className={`capacity-${level}`} style={{ width: `${pct}%` }} />
                      </span>
                    </span>
                  ) : (
                    <span className="sailing-capacity">
                      <span className="capacity-label">Unavailable</span>
                    </span>
                  )}
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

// Date-only strings compare correctly as text; shift in UTC so the day never moves.
const shiftDays = (date: string, days: number) =>
  new Date(new Date(date).getTime() + days * 86400000).toISOString().slice(0, 10)

const addMonth = (month: string, n: number) => {
  const [y, m] = month.split('-').map(Number)
  const d = new Date(Date.UTC(y, m - 1 + n, 1))
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}`
}

// Two clicks pick a range; the committed range only changes on the second one,
// so closing early leaves it as it was.
function RangePicker({ from, to, earliest, latest, wrapRef, onPick, onClose }: {
  from: string; to: string; earliest: string; latest: string
  wrapRef: RefObject<HTMLSpanElement | null>
  onPick: (from: string, to: string) => void; onClose: () => void
}) {
  const [month, setMonth] = useState(to.slice(0, 7))
  const [start, setStart] = useState('')
  const endRef = useRef<HTMLButtonElement>(null)
  const [a, b] = start ? [start, start] : [from, to]
  const first = earliest.slice(0, 7)
  const last = latest.slice(0, 7)
  const lead = weekdayIndex(`${month}-01`)
  const [year, monthNumber] = month.split('-').map(Number)
  const daysInMonth = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate()

  // Escape and Cancel hand focus back to the toggle; outside clicks keep their focus.
  const close = useCallback(() => {
    onClose()
    wrapRef.current?.querySelector<HTMLButtonElement>('[aria-haspopup="dialog"]')?.focus()
  }, [onClose, wrapRef])

  useEffect(() => {
    (endRef.current ?? wrapRef.current?.querySelector<HTMLButtonElement>('.range-day:not(:disabled)'))?.focus()
  }, [wrapRef])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close() }
    const onDown = (e: MouseEvent) => {
      if (!wrapRef.current?.contains(e.target as Node)) onClose()
    }
    document.addEventListener('keydown', onKey)
    document.addEventListener('mousedown', onDown)
    return () => {
      document.removeEventListener('keydown', onKey)
      document.removeEventListener('mousedown', onDown)
    }
  }, [close, onClose, wrapRef])

  const pick = (date: string) => {
    if (!start) return setStart(date)
    onPick(date < start ? date : start, date < start ? start : date)
  }

  return (
    <span className="range-picker" role="dialog" aria-label="Choose date range">
      <span className="range-nav">
        <button className="text-button day-button" type="button" aria-label="Previous month"
          disabled={month <= first} onClick={() => setMonth(addMonth(month, -1))}>‹</button>
        {monthLabel(month)}
        <button className="text-button day-button" type="button" aria-label="Next month"
          disabled={month >= last} onClick={() => setMonth(addMonth(month, 1))}>›</button>
      </span>
      <span className="range-grid">
        {weekdays.map((name) => <span key={name} className="calendar-head">{name}</span>)}
        {Array.from({ length: lead }, (_, i) => <span key={`lead-${i}`} />)}
        {Array.from({ length: daysInMonth }, (_, i) => {
          const date = `${month}-${pad(i + 1)}`
          const edge = date === a || date === b
          return (
            <button key={date} ref={date === to ? endRef : undefined} type="button" disabled={date < earliest || date > latest}
              aria-label={formatDay(date, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })}
              className={`range-day${edge ? ' is-edge' : date > a && date < b ? ' in-range' : ''}`}
              onClick={() => pick(date)}>{i + 1}</button>
          )
        })}
      </span>
      <span className="range-foot">
        <span className="range-hint">{start ? 'Pick an end date' : 'Pick a start date'}</span>
        <button className="text-button" type="button" onClick={close}>Cancel</button>
      </span>
    </span>
  )
}

// Keyed by route in History, so the range resets whenever the route changes.
function Summary({ sailings }: { sailings: Sailing[] }) {
  const dates = sailings.map((s) => s.serviceDate)
  const earliest = dates.reduce((a, d) => (d < a ? d : a))
  const latest = dates.reduce((a, d) => (d > a ? d : a))
  const defaultFrom = shiftDays(latest, -29)
  const [from, setFrom] = useState(defaultFrom < earliest ? earliest : defaultFrom)
  const [to, setTo] = useState(latest)
  const list = sailings.filter((s) => s.serviceDate >= from && s.serviceDate <= to)
  const full = list.filter(isFull).length
  const cancelled = list.filter(isCancelled).length
  const avg = averageFill(list)
  const dayOf = (date: string) => formatDay(date, { month: 'short', day: 'numeric', year: 'numeric' })

  const [open, setOpen] = useState(false)
  const wrapRef = useRef<HTMLSpanElement>(null)
  const range = from.slice(0, 4) === to.slice(0, 4)
    ? `${formatDay(from, { month: 'short', day: 'numeric' })} – ${dayOf(to)}`
    : `${dayOf(from)} – ${dayOf(to)}`

  const byTime = groupBy(list, slotOf, timeLabel)
  const wd = (s: Sailing) => weekdayIndex(s.serviceDate)
  const extremeRows = [
    extremes(groupBy(list, (s) => String(wd(s)), fullWeekday)),
    extremes(byTime),
    extremes(groupBy(list, (s) => (s.scheduledTime ? `${wd(s)}${slotOf(s)}` : null),
      (s) => `${weekdays[wd(s)]} ${timeLabel(s)}`)),
  ]
  const cell = (r?: { label: string; avg: number | null; n: number }) => r ? (
    <td>
      <span className="sailing-time">{r.label}</span>
      <span className="sailing-detail">{Math.round(r.avg!)}% full · {r.n} sailings</span>
    </td>
  ) : <td>—</td>

  return (
    <>
      <p className="sailings-header">
        <span className="range-wrap" ref={wrapRef}>
          <button className="text-button" type="button" aria-haspopup="dialog" aria-expanded={open}
            onClick={() => setOpen(!open)}>
            {range}
            <svg className="range-icon" viewBox="0 0 16 16" fill="none" aria-hidden="true">
              <rect x="2" y="3" width="12" height="11" rx="2" />
              <path d="M2 6.5h12M5.5 1.5v3M10.5 1.5v3" />
            </svg>
          </button>
          {open && (
            <RangePicker from={from} to={to} earliest={earliest} latest={latest}
              wrapRef={wrapRef} onClose={() => setOpen(false)}
              onPick={(a, b) => { setFrom(a); setTo(b); setOpen(false) }} />
          )}
        </span>
        , Pacific time
      </p>
      {list.length === 0 ? <p className="message">No sailings in this period</p> : (
        <>
          <dl className="sailing-list summary-stats">
            <div>
              <dt className="sailing-detail">Sailings</dt>
              <dd className="sailing-time">{list.length}</dd>
            </div>
            <div>
              <dt className="sailing-detail">Sold out</dt>
              <dd className="sailing-time">
                {full}
                <span className="sailing-detail">{Math.round((100 * full) / list.length)}% of sailings</span>
              </dd>
            </div>
            <div>
              <dt className="sailing-detail">Cancelled</dt>
              <dd className={cancelled > 0 ? 'sailing-time status-cancelled' : 'sailing-time'}>{cancelled}</dd>
            </div>
            <div>
              <dt className="sailing-detail">Average car fill</dt>
              <dd className="sailing-time">{avg === null ? '—' : `${Math.round(avg)}%`}</dd>
            </div>
          </dl>
          {extremeRows.some((r) => r.busiest) && (
            <>
              <p className="sailings-header">Busiest and quietest</p>
              <div className="sailing-list">
                <table className="sailing-table extremes-table">
                  <thead>
                    <tr>
                      <th scope="col"><span className="sr-only">Ranking</span></th>
                      <th scope="col">Day</th>
                      <th scope="col">Time</th>
                      <th scope="col">Day and time</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(['Busiest', 'Quietest'] as const).map((label) => (
                      <tr key={label} className="sailing-row">
                        <th scope="row" className="extreme-label">{label}</th>
                        {extremeRows.map((r) => cell(r[label === 'Busiest' ? 'busiest' : 'quietest']))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
          <p className="sailings-header">By departure time</p>
          <SummaryRows groups={byTime} />
        </>
      )}
    </>
  )
}

function History({ routeCode, view, sailingDuration }: {
  routeCode: string; view: 'calendar' | 'summary'; sailingDuration: string
}) {
  const [sailings, setSailings] = useState<Sailing[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [month, setMonth] = useState('')
  const [selected, setSelected] = useState('')

  useEffect(() => {
    const controller = new AbortController()
    setLoading(true)
    setError('')
    setSelected('')
    fetch(`${apiBaseUrl}/ferries/history?route_code=${encodeURIComponent(routeCode)}`, {
      signal: controller.signal,
    })
      .then((response) => {
        if (!response.ok) throw new Error(`History request failed (${response.status}).`)
        return response.json() as Promise<Sailing[]>
      })
      .then((data) => {
        setSailings(data)
        setMonth(data.length ? data[data.length - 1].serviceDate.slice(0, 7) : '')
        setLoading(false)
      })
      .catch((reason) => {
        if (reason instanceof Error && reason.name === 'AbortError') return
        setError(reason instanceof Error ? reason.message : 'The history could not be loaded.')
        setLoading(false)
      })
    return () => controller.abort()
  }, [routeCode])

  const { months, byDay } = useMemo(() => {
    const byDay = new Map<string, Sailing[]>()
    for (const s of sailings) byDay.set(s.serviceDate, [...(byDay.get(s.serviceDate) ?? []), s])
    return { months: [...new Set(sailings.map((s) => s.serviceDate.slice(0, 7)))].sort(), byDay }
  }, [sailings])

  if (loading) return <p className="hint" role="status">Loading history…</p>
  if (error) return <p className="message" role="alert">We couldn’t load the history. {error}</p>
  if (sailings.length === 0) return <p className="message">No history yet for this route.</p>

  const pct = (value: number | null) => (value === null ? '—' : `${Math.round(value)}%`)
  const monthIndex = months.indexOf(month)
  const [year, monthNumber] = month.split('-').map(Number)
  const lead = weekdayIndex(`${month}-01`)
  const daysInMonth = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate()
  const selectedList = [...(byDay.get(selected) ?? [])].sort((a, b) =>
    (a.scheduledTime ?? '').localeCompare(b.scheduledTime ?? ''))

  const goToMonth = (next: string) => { setMonth(next); setSelected('') }

  if (view === 'summary') return <Summary key={routeCode} sailings={sailings} />

  return (
    <div className="history">
      <p className="sailings-header">
        <button className="text-button day-button" type="button" aria-label="Previous month"
          disabled={monthIndex <= 0} onClick={() => goToMonth(months[monthIndex - 1])}>‹</button>
        {monthLabel(month)}, Pacific time
        <button className="text-button day-button" type="button" aria-label="Next month"
          disabled={monthIndex >= months.length - 1} onClick={() => goToMonth(months[monthIndex + 1])}>›</button>
      </p>
      <div className="sailing-list">
      <div className="calendar">
        {weekdays.map((name) => <span key={name} className="calendar-head">{name}</span>)}
        {Array.from({ length: lead }, (_, i) => <span key={`lead-${i}`} />)}
        {Array.from({ length: daysInMonth }, (_, i) => {
          const day = i + 1
          const date = `${month}-${pad(day)}`
          const list = byDay.get(date)
          const dateText = formatDay(date, { month: 'short', day: 'numeric', year: 'numeric' })
          if (!list) {
            return (
              <span key={date} className="calendar-day is-empty"
                aria-label={`${dateText}: no data`}>
                <span className="calendar-num">{day}</span>
              </span>
            )
          }
          const full = list.filter(isFull).length
          const cancelled = list.filter(isCancelled).length
          const label = `${dateText}: ${list.length} sailings, ${full} full, ${cancelled} cancelled, ` +
            `average car fill ${pct(averageFill(list))}`
          return (
            <button key={date} type="button" title={label} aria-label={label}
              aria-pressed={selected === date}
              className={`calendar-day heat-${dayStep(list)}`}
              onClick={() => setSelected(selected === date ? '' : date)}>
              <span className="calendar-num">{day}</span>
              {full > 0 && <span className="calendar-stat">{full} full</span>}
              {cancelled > 0 && <span className="calendar-stat status-cancelled">{cancelled} cancelled</span>}
            </button>
          )
        })}
      </div>
      </div>

      {selectedList.length > 0 && (
        <>
          <p className="sailings-header">{formatServiceDate(selected)}, Pacific time</p>
          <div className="sailing-list">
            <table className="sailing-table">
              <thead>
                <tr>
                  <th scope="col">Departure</th>
                  <th scope="col">Arrival</th>
                  <th scope="col">Ferry</th>
                  <th scope="col" className="col-space">Car fill</th>
                </tr>
              </thead>
              <tbody>
                {selectedList.map((s, i) => (
                  <SailingRow key={s.scheduledTime ?? i} sailing={s} sailingDuration={sailingDuration} past />
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  )
}

export default History
