import { addDays, differenceInDays, format, parseISO } from 'date-fns'

// Anchor: May 17, 2026 = known cycle start
// Use T12:00:00 (noon) to avoid UTC midnight timezone boundary issues
const ANCHOR = parseISO('2026-05-17T12:00:00')

// Parse a 'yyyy-MM-dd' string as noon local time (never UTC midnight).
export function parseLocalNoon(dateStr: string): Date {
  const [y, m, d] = dateStr.split('-').map(Number)
  return new Date(y, m - 1, d, 12, 0, 0)
}

export function getCycleForDate(date?: Date | string): {
  cycleStart: Date
  cycleEnd: Date
  dayNum: number
} {
  // Normalize input: string dates parsed as noon to avoid timezone shifts
  let d: Date
  if (!date) {
    // Default: today at noon local time
    const now = new Date()
    d = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 12, 0, 0)
  } else if (typeof date === 'string') {
    // yyyy-MM-dd string — treat as noon local time
    const [y, m, day] = date.split('-').map(Number)
    d = new Date(y, m - 1, day, 12, 0, 0)
  } else {
    d = date
  }

  const daysSinceAnchor = differenceInDays(d, ANCHOR)
  const cycleIndex = daysSinceAnchor >= 0
    ? Math.floor(daysSinceAnchor / 14)
    : Math.floor(daysSinceAnchor / 14) - 1

  const cycleStart = addDays(ANCHOR, cycleIndex * 14)
  const cycleEnd = addDays(cycleStart, 13)
  const dayNum = differenceInDays(d, cycleStart) + 1

  return { cycleStart, cycleEnd, dayNum }
}

// Whole-cycle offset between the cycle containing `date` and today's cycle.
// 0 = current cycle, -1 = immediately previous, < -1 = older/historical, > 0 = future.
export function cycleOffsetFromToday(date?: Date | string): number {
  const today = getCycleForDate()
  const target = getCycleForDate(date)
  return Math.round(differenceInDays(target.cycleStart, today.cycleStart) / 14)
}

// A date is editable only if it falls in the current cycle (offset 0) or the
// immediately previous cycle (offset -1). Older/future cycles are read-only.
// Shared by the client UI and the server-side write-route guards.
//
// `now` defaults to the runtime clock. On the server that clock is UTC, which can
// sit ~1 day ahead of the operator's US-local date around a cycle rollover; to
// avoid wrongly blocking a legitimate previous-cycle edit, a date is treated as
// editable if it qualifies against either today OR yesterday as the reference day.
export function isEditableDate(dateStr: string, now: Date = new Date()): boolean {
  const noon = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate(), 12, 0, 0)
  const target = getCycleForDate(dateStr)
  const editableFor = (ref: Date) => {
    const today = getCycleForDate(noon(ref))
    const off = Math.round(differenceInDays(target.cycleStart, today.cycleStart) / 14)
    return off === 0 || off === -1
  }
  const yesterday = new Date(now.getTime() - 86_400_000)
  return editableFor(now) || editableFor(yesterday)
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
  return format(parseISO(dateStr), 'EEE')
}

export function shortDate(dateStr: string): string {
  return format(parseISO(dateStr), 'M/d')
}
