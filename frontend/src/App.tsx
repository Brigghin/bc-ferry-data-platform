import { useEffect, useMemo, useState } from 'react'
import './App.css'
import { apiBaseUrl } from './api'
import History from './History'
import { SailingRow, formatServiceDate, timeZone, type Sailing } from './SailingRow'

type FerryRoute = {
  routeCode: string
  fromTerminalCode: string
  toTerminalCode: string
  sailingDuration: string
  sailings: Sailing[]
}

const terminalNames: Record<string, string> = {
  TSA: 'Tsawwassen (Vancouver)',
  SWB: 'Swartz Bay (Victoria)',
  HSB: 'Horseshoe Bay (West Vancouver)',
  DUK: 'Duke Point (Nanaimo)',
  NAN: 'Departure Bay (Nanaimo)',
  LNG: 'Langdale (Sunshine Coast)',
  BOW: 'Snug Cove (Bowen Island)',
  FUL: 'Fulford Harbour (Salt Spring Island)',
  SGI: 'Southern Gulf Islands',
}

function terminalName(code: string): string {
  return terminalNames[code] ?? code
}

// Pinned terminals always sort first, in this order; the rest sort by name.
const pinnedTerminals = ['TSA', 'SWB']

function compareTerminals(a: string, b: string): number {
  const rank = (code: string) => {
    const index = pinnedTerminals.indexOf(code)
    return index === -1 ? pinnedTerminals.length : index
  }
  return rank(a) - rank(b) || terminalName(a).localeCompare(terminalName(b))
}

function shortTerminalName(code: string): string {
  return terminalName(code).split(' (')[0]
}

function getTodayInBCTime(): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date())
  const part = (type: string) => parts.find((item) => item.type === type)?.value ?? ''
  return `${part('year')}-${part('month')}-${part('day')}`
}

function App() {
  const [routes, setRoutes] = useState<FerryRoute[]>([])
  const [loading, setLoading] = useState(true)
  const [slow, setSlow] = useState(false)
  const [error, setError] = useState('')
  const [origin, setOrigin] = useState('')
  const [destination, setDestination] = useState('')
  const [reloadCount, setReloadCount] = useState(0)
  const [day, setDay] = useState('')
  const [view, setView] = useState<'sailings' | 'calendar' | 'summary'>('sailings')

  useEffect(() => {
    const controller = new AbortController()
    // a cold-starting backend can take a minute; only mention it if the load is slow
    const slowTimer = setTimeout(() => setSlow(true), 3000)

    async function loadSchedule() {
      setLoading(true)
      setError('')
      try {
        const response = await fetch(`${apiBaseUrl}/ferries/`, {
          signal: controller.signal,
        })
        if (!response.ok) {
          throw new Error(`Schedule request failed (${response.status}).`)
        }
        const data: FerryRoute[] = await response.json()
        setRoutes(data)
      } catch (reason) {
        if (reason instanceof Error && reason.name === 'AbortError') return
        setError(
          reason instanceof Error
            ? reason.message
            : 'The sailing schedule could not be loaded.',
        )
      } finally {
        clearTimeout(slowTimer)
        if (!controller.signal.aborted) {
          setLoading(false)
          setSlow(false)
        }
      }
    }

    void loadSchedule()
    return () => {
      clearTimeout(slowTimer)
      controller.abort()
    }
  }, [reloadCount])

  const origins = useMemo(
    () =>
      [...new Set(routes.map((route) => route.fromTerminalCode))].sort(compareTerminals),
    [routes],
  )

  const destinations = useMemo(
    () =>
      routes
        .filter((route) => route.fromTerminalCode === origin)
        .map((route) => route.toTerminalCode)
        .sort(compareTerminals),
    [routes, origin],
  )

  const findRoute = (from: string, to: string) =>
    routes.find(
      (route) => route.fromTerminalCode === from && route.toTerminalCode === to,
    )

  const selectedRoute = origin && destination ? findRoute(origin, destination) : undefined
  const canSwap = Boolean(selectedRoute && findRoute(destination, origin))

  const sailings = useMemo(() => {
    if (!selectedRoute) return []
    return [...selectedRoute.sailings].sort((a, b) => {
      if (!a.scheduledTime) return 1
      if (!b.scheduledTime) return -1
      return a.scheduledTime.localeCompare(b.scheduledTime)
    })
  }, [selectedRoute])

  const sailingDays = [...new Set(sailings.map((sailing) => sailing.serviceDate))]
  // falls back to the first day when the chosen one isn't in this route's data
  const shownDay = sailingDays.includes(day) ? day : sailingDays[0]
  const dayIndex = sailingDays.indexOf(shownDay)
  const prevDay = sailingDays[dayIndex - 1]
  const nextDay = sailingDays[dayIndex + 1]

  function chooseOrigin(code: string) {
    setOrigin(code)
    if (!findRoute(code, destination)) setDestination('')
  }

  function swap() {
    setOrigin(destination)
    setDestination(origin)
  }

  return (
    <div className="app-shell">
      <svg className="contours" viewBox="0 0 1200 420" preserveAspectRatio="none" aria-hidden="true">
        <path d="M-20 70c180 40 300-30 470 10s260 80 420 30 230-60 360-20" />
        <path d="M-20 130c160 30 320-20 480 20s280 70 430 30 220-50 340-10" />
        <path d="M-20 200c200 20 330-10 500 30s250 50 410 20 210-30 330 0" />
        <path d="M-20 280c170 10 340 10 500 30s270 30 420 10 200-10 320 10" />
        <path d="M-20 360c220 0 360 20 520 30s260 10 400 0 180 0 320 10" />
      </svg>
      <header className="topbar">
        <a className="brand" href="/" aria-label="Coastline home">
          <svg className="brand-mark" viewBox="0 0 32 32" fill="none" aria-hidden="true">
            <path d="M4 20.5c4.2 0 4.2-3 8.4-3s4.2 3 8.4 3 4.2-3 7.2-3" />
            <path d="M4 25.5c4.2 0 4.2-3 8.4-3s4.2 3 8.4 3 4.2-3 7.2-3" />
            <path d="M10 14h13l-2-5H13l-3 5Zm4 0v-5m5 5v-5" />
          </svg>
          <span className="brand-name">Coastline</span>
        </a>
      </header>

      <main className="main-content">
        <h1>Where are you sailing?</h1>

        <div className="selectors">
          <label className="field">
            <span className="field-label">From</span>
            <span className="select-wrap">
              <select
                value={origin}
                onChange={(event) => chooseOrigin(event.target.value)}
                disabled={loading || Boolean(error)}
              >
                <option value="">{loading ? 'Loading…' : 'Choose origin'}</option>
                {origins.map((code) => (
                  <option key={code} value={code}>
                    {terminalName(code)}
                  </option>
                ))}
              </select>
              <Chevron />
            </span>
          </label>

          <button
            className="swap-button"
            type="button"
            onClick={swap}
            disabled={!canSwap}
            aria-label="Swap origin and destination"
          >
            <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <path d="M4 8h15m0 0-4-4m4 4-4 4M20 16H5m0 0 4-4m-4 4 4 4" />
            </svg>
          </button>

          <label className="field">
            <span className="field-label">To</span>
            <span className="select-wrap">
              <select
                value={destination}
                onChange={(event) => setDestination(event.target.value)}
                disabled={!origin}
              >
                <option value="">Choose destination</option>
                {destinations.map((code) => (
                  <option key={code} value={code}>
                    {terminalName(code)}
                  </option>
                ))}
              </select>
              <Chevron />
            </span>
          </label>
        </div>

        {error ? (
          <div className="message" role="alert">
            <p>We couldn’t load the sailing schedule. {error}</p>
            <button
              className="text-button"
              type="button"
              onClick={() => setReloadCount((count) => count + 1)}
            >
              Try again
            </button>
          </div>
        ) : selectedRoute ? (
          <section className="sailings" aria-label="Sailings" aria-live="polite">
            <p className="crossing" key={selectedRoute.routeCode + origin}>
              <span>{shortTerminalName(origin)}</span>
              <span className="crossing-course">
                <span className="crossing-duration">{selectedRoute.sailingDuration}</span>
                <svg viewBox="0 0 100 12" preserveAspectRatio="none" aria-hidden="true">
                  <line x1="4" y1="6" x2="96" y2="6" />
                  <circle cx="4" cy="6" r="3" />
                  <circle cx="96" cy="6" r="3" />
                </svg>
              </span>
              <span>{shortTerminalName(destination)}</span>
            </p>
            <div className="view-toggle" role="group" aria-label="View">
              {(['sailings', 'calendar', 'summary'] as const).map((name) => (
                <button key={name} type="button" aria-pressed={view === name}
                  onClick={() => setView(name)}>
                  {name[0].toUpperCase() + name.slice(1)}
                </button>
              ))}
            </div>
            {view !== 'sailings' ? (
              <History routeCode={selectedRoute.routeCode} view={view}
                sailingDuration={selectedRoute.sailingDuration} />
            ) : sailings.length > 0 ? (
              <>
                <p className="sailings-header">
                  <button className="text-button day-button" type="button" aria-label="Previous day"
                    disabled={!prevDay} onClick={() => setDay(prevDay)}>‹</button>
                  {formatServiceDate(shownDay)}, Pacific time
                  <button className="text-button day-button" type="button" aria-label="Next day"
                    disabled={!nextDay} onClick={() => setDay(nextDay)}>›</button>
                </p>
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
                      {sailings
                        .filter((sailing) => sailing.serviceDate === shownDay)
                        .map((sailing, index) => (
                          <SailingRow
                            key={sailing.scheduledTime ?? index}
                            sailing={sailing}
                            sailingDuration={selectedRoute.sailingDuration}
                          />
                        ))}
                    </tbody>
                  </table>
                </div>
              </>
            ) : (
              <>
                <p className="sailings-header">{formatServiceDate(getTodayInBCTime())}, Pacific time</p>
                <div className="sailing-list">
                  <p className="message">No upcoming sailings on this route.</p>
                </div>
              </>
            )}
          </section>
        ) : (
          loading ? (
            slow && (
              <p className="hint" role="status">
                Waking up the server. The first load can take up to a minute.
              </p>
            )
          ) : (
            <p className="hint">Pick both ends of your trip to see upcoming sailings.</p>
          )
        )}
      </main>
    </div>
  )
}

function Chevron() {
  return (
    <svg className="select-chevron" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path d="m4 6 4 4 4-4" />
    </svg>
  )
}

export default App
