import { addDays, differenceInDays, format } from 'date-fns'

// Anchor: May 17, 2026 = known cycle start.
// Constructed at NOON LOCAL time. Never use `new Date('2026-05-17')` — a date-only
// string is parsed as UTC midnight, which lands on the previous day in US timezones
// (UTC-5 to UTC-7) and shifts the whole cycle by one day.
const ANCHOR = new Date(2026, 4, 17, 12, 0, 0)

// Parse a 'yyyy-MM-dd' string as noon local time (never UTC midnight).
export function parseLocalNoon(dateStr: string): Date {
  const [y, m, d] = dateStr.split('-').map(Number)
  return new Date(y, m - 1, d, 12, 0, 0)
}

// Normalize any Date to noon local so day-difference math is stable across DST.
function atNoon(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate(), 12, 0, 0)
}

export function getCycleForDate(date: Date = new Date()): {
  cycleStart: Date
  cycleEnd: Date
  dayNum: number  // 1-14
} {
  const d = atNoon(date)
  const daysSinceAnchor = differenceInDays(d, ANCHOR)
  // Handle dates before anchor
  const cycleIndex = daysSinceAnchor >= 0
    ? Math.floor(daysSinceAnchor / 14)
    : Math.floor(daysSinceAnchor / 14) - 1

  const cycleStart = addDays(ANCHOR, cycleIndex * 14)
  const cycleEnd = addDays(cycleStart, 13)
  const dayNum = differenceInDays(d, cycleStart) + 1

  return { cycleStart, cycleEnd, dayNum }
}

export function getCycleDates(cycleStart: Date): string[] {
  return Array.from({ length: 14 }, (_, i) =>
    format(addDays(cycleStart, i), 'yyyy-MM-dd')
  )
}

export function formatCycleLabel(start: Date, end: Date): string {
  return `${format(start, 'MMM d')} – ${format(end, 'MMM d, yyyy')}`
}

export function dowLabel(dateStr: string): string {
  return format(parseLocalNoon(dateStr), 'EEE')
}

export function shortDate(dateStr: string): string {
  return format(parseLocalNoon(dateStr), 'M/d')
}
