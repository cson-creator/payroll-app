import { ReportData } from '@/types'
import { SHIFTKEY_SPECIALTY_MAP, NURSING_CORE, buildResolver, DeptResolver } from './departments'

function isWeekday(dateStr: string): boolean {
  const [y, m, d] = dateStr.split('-').map(Number)
  const dow = new Date(y, m - 1, d, 12, 0, 0).getDay()
  return dow >= 1 && dow <= 5
}

// Compute per-day nursing totals for one day.
// Empeon hours are attributed per the facility config: excluded tags drop out,
// absorbed tags fold into their target, moved tags follow their new category.
// Shared by the report (ReportPreview) and the dashboard summary.
export function computeDay(day: ReportData['days'][0], census: number | null, resolver: DeptResolver) {
  const sk = day.shiftkey

  const skCanon: Record<string, number> = {}
  for (const [spec, hrs] of Object.entries(sk)) {
    const canon = SHIFTKEY_SPECIALTY_MAP[spec] || spec
    skCanon[canon] = (skCanon[canon] || 0) + hrs
  }

  const eff: Record<string, { reg: number; ot: number }> = {}
  for (const [cc2, h] of Object.entries(day.empeon)) {
    if (!resolver.active(cc2)) continue
    const tgt = resolver.target(cc2)
    if (!eff[tgt]) eff[tgt] = { reg: 0, ot: 0 }
    eff[tgt].reg += h.reg
    eff[tgt].ot += h.ot
  }

  // Auto-DON: the DON works fixed weekday hours but doesn't clock in via Empeon.
  // If DON is an active line with no hours on a weekday, attribute 8h.
  if (resolver.active('DON') && !((eff['DON']?.reg || 0) + (eff['DON']?.ot || 0)) && isWeekday(day.date)) {
    eff['DON'] = { reg: 8, ot: 0 }
  }

  const effReg = (t: string) => eff[t]?.reg || 0
  const effOT = (t: string) => eff[t]?.ot || 0
  const H = (t: string) => effReg(t) + effOT(t)
  const getSK = (names: string[]) => names.reduce((sum, n) => sum + (skCanon[n] || 0), 0)

  const rnHrs   = H('RN')
  const lvnHrs  = H('LVN')
  const rnlvnAg = getSK(['RN', 'LVN'])
  const cmaHrs  = H('CMT')
  const cmaAg   = getSK(['CMT'])
  const cnaHrs  = H('CNA')
  const cnaAg   = getSK(['CNA'])

  const adminTags = Object.keys(eff).filter(
    t => resolver.rule(t).cc1_group === 'Nursing' && !NURSING_CORE.includes(t)
  )
  const adminHrs = adminTags.reduce((sum, t) => sum + H(t), 0)
  const totalOT  = effOT('RN') + effOT('LVN') + effOT('CMT') + effOT('CNA')
  const agencyTotal = rnlvnAg + cmaAg + cnaAg

  const rnlvnTotal  = rnHrs + lvnHrs + rnlvnAg
  const rnlvncma    = rnlvnTotal + cmaHrs + cmaAg
  const cnaTotal    = cnaHrs + cnaAg
  const allNursing  = rnlvncma + cnaTotal + adminHrs

  const ppd = (hrs: number) => census ? hrs / census : 0

  return {
    rnHrs, lvnHrs, rnlvnAg, cmaHrs, cmaAg, cnaHrs, cnaAg, adminHrs, adminTags,
    totalOT, agencyTotal, rnlvnTotal, rnlvncma, cnaTotal, allNursing,
    ppd, skCanon, eff, effReg, effOT,
  }
}

export interface CycleSummary {
  series: (number | null)[]      // All-nursing PPD per cycle day (null = no census yet)
  avg: number                     // mean of completed days
  latest: { ppd: number | null; census: number | null; dayNum: number }
}

// Summarize a facility's current cycle for the dashboard.
export function summarizeCycle(data: ReportData): CycleSummary {
  const resolver = buildResolver(data.departments)
  const series = data.days.map(d => d.census ? computeDay(d, d.census, resolver).allNursing / d.census : null)
  const done = series.filter((v): v is number => v != null)
  const avg = done.length ? done.reduce((a, b) => a + b, 0) / done.length : 0

  let latest: CycleSummary['latest'] = { ppd: null, census: null, dayNum: 0 }
  data.days.forEach((d, i) => {
    if (d.census != null) latest = { ppd: series[i], census: d.census, dayNum: i + 1 }
  })
  return { series, avg, latest }
}
