import { shownFill } from './api'

export const timeZone = 'America/Vancouver'

export type Sailing = {
  serviceDate: string
  scheduledTime: string | null
  actualDepartureTime: string | null
  actualArrivalTime: string | null
  capacityKnown: boolean
  carCapacityKnown: boolean
  oversizeCapacityKnown: boolean
  fill: number
  carFill: number
  oversizeFill: number
  vesselName: string
  status: string
  observedAt: string | null
  APICapturedAt: string | null
}

export function formatServiceDate(serviceDate: string): string {
  // serviceDate is a plain calendar date, so format it in UTC to avoid shifting the day.
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'UTC',
    weekday: 'long',
    month: 'long',
    day: 'numeric',
  }).format(new Date(serviceDate))
}

export function formatTime(value: string | null): string {
  if (!value) return '—'
  // en-US gives the compact "7:05 AM" rather than en-CA's "7:05 a.m."
  return new Intl.DateTimeFormat('en-US', {
    timeZone,
    hour: 'numeric',
    minute: '2-digit',
  })
    .format(new Date(value))
    .replace(/\s/, ' ') // keep "7:05 AM" on one line
}

// sailingDuration comes from the backend as '1h 35m', '40m', '2h' or ''
export function addDuration(start: string | null, duration: string): string | null {
  const minutes =
    Number(duration.match(/(\d+)h/)?.[1] ?? 0) * 60 + Number(duration.match(/(\d+)m/)?.[1] ?? 0)
  if (!start || !minutes) return null
  return new Date(new Date(start).getTime() + minutes * 60_000).toISOString()
}

export function SailingRow({ sailing, sailingDuration, past }: { sailing: Sailing; sailingDuration: string; past?: boolean }) {
  const cancelled = sailing.status === 'cancelled'
  const shown = shownFill(sailing)
  const fill = cancelled ? 0 : Math.min(Math.max(shown ?? 0, 0), 100)
  // shortcut: upstream sends fill 0 when capacity was never reported, so a true 0% fill
  // reads as unknown; add a backend "fill captured" flag if that matters.
  const hasFill = cancelled || shown !== null
  const full = hasFill && fill >= 100
  const level = full ? 'full' : fill >= 80 ? 'busy' : 'open'
  const departure = sailing.actualDepartureTime ?? sailing.scheduledTime
  const eta =
    sailing.actualArrivalTime || cancelled
      ? null
      : addDuration(departure, sailingDuration)
  // upstream never marks some routes (e.g. Swartz Bay departures) arrived, so a passed ETA counts
  const arrived =
    !past && (sailing.status === 'arrived' ||
    (sailing.status === 'departed' && eta !== null && new Date(eta).getTime() < Date.now()))
  const rowClass = ['sailing-row', full && !past && 'is-full', arrived && 'is-arrived', cancelled && 'is-cancelled', past && 'is-past']
    .filter(Boolean)
    .join(' ')

  return (
    <tr className={rowClass}>
      <td>
        <span className="sailing-time">{formatTime(departure)}</span>
        {departure !== sailing.scheduledTime && (
          <span className="sailing-detail">Scheduled {formatTime(sailing.scheduledTime)}</span>
        )}
        {cancelled && <span className="sailing-detail sailing-cancelled">Cancelled</span>}
      </td>
      <td className="sailing-arrival">
        {eta && <span className="sailing-detail">ETA</span>}
        {formatTime(sailing.actualArrivalTime ?? eta)}
      </td>
      <td className="sailing-vessel">{sailing.vesselName}</td>
      <td>
        {hasFill ? (
          <span className="sailing-capacity">
            <span className="capacity-label">{`${fill}%`}</span>
            <span className="capacity-meter">
              <span className={`capacity-${level}`} style={{ width: `${fill}%` }} />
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
}
