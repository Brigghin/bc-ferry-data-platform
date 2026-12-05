export const apiBaseUrl = import.meta.env.DEV
  ? '/api'
  : 'https://bc-ferry-data-platform.onrender.com'

// Car fill when known, else overall fill (some routes never report car fill); null if neither.
// Departed sailings clear the flags but keep their value, so a nonzero value counts as known.
export function shownFill(s: {
  carFill: number
  carCapacityKnown: boolean
  fill: number
  capacityKnown: boolean
}): number | null {
  if (s.carCapacityKnown || s.carFill > 0) return s.carFill
  if (s.capacityKnown || s.fill > 0) return s.fill
  return null
}
