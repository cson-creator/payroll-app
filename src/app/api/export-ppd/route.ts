import { NextRequest, NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { buildResolver } from '@/lib/departments'
import { computeDay } from '@/lib/ppd'
import { getCycleForDate, dowLabel } from '@/lib/cycle'
import { ReportDay } from '@/types'
import * as XLSX from 'xlsx'

export const runtime = 'nodejs'

// Excel export of per-day payroll PPD + hours for an arbitrary date range (≤ 2 years).
// Uses the same computeDay/buildResolver logic as the report, so exported values
// match what the on-screen report and dashboard show.
export async function GET(req: NextRequest) {
  const facilityId = req.nextUrl.searchParams.get('facilityId')
  const start = req.nextUrl.searchParams.get('start')
  const end = req.nextUrl.searchParams.get('end')

  if (!facilityId || !start || !end) {
    return NextResponse.json({ error: 'Missing facilityId, start, or end' }, { status: 400 })
  }
  if (start > end) {
    return NextResponse.json({ error: 'Start date must be on or before the end date.' }, { status: 400 })
  }
  // Cap the span at 2 years (inclusive → 731 days covers two leap years).
  const spanDays = Math.round(
    (new Date(end + 'T12:00:00').getTime() - new Date(start + 'T12:00:00').getTime()) / 86_400_000
  )
  if (spanDays > 731) {
    return NextResponse.json({ error: 'Date range cannot exceed 2 years.' }, { status: 400 })
  }

  const { data: facility } = await supabaseAdmin
    .from('facilities').select('id, name, cms_id').eq('id', facilityId).single()
  if (!facility) return NextResponse.json({ error: 'Facility not found' }, { status: 404 })

  const { data: departments } = await supabaseAdmin
    .from('facility_departments').select('*').eq('facility_id', facilityId)

  const [{ data: empeonRows }, { data: shiftkeyRows }, { data: censusRows }] = await Promise.all([
    supabaseAdmin.from('daily_empeon').select('*').eq('facility_id', facilityId).gte('date', start).lte('date', end),
    supabaseAdmin.from('daily_shiftkey').select('*').eq('facility_id', facilityId).gte('date', start).lte('date', end),
    supabaseAdmin.from('daily_census').select('*').eq('facility_id', facilityId).gte('date', start).lte('date', end),
  ])

  // Index everything by date.
  const empeonByDate: Record<string, Record<string, { reg: number; ot: number }>> = {}
  for (const r of empeonRows || []) {
    if (!empeonByDate[r.date]) empeonByDate[r.date] = {}
    empeonByDate[r.date][r.cc2_name] = { reg: Number(r.reg_hours), ot: Number(r.ot_hours) }
  }
  const skByDate: Record<string, Record<string, number>> = {}
  for (const r of shiftkeyRows || []) {
    if (!skByDate[r.date]) skByDate[r.date] = {}
    skByDate[r.date][r.specialty] = Number(r.hours)
  }
  const censusByDate: Record<string, number> = {}
  for (const r of censusRows || []) censusByDate[r.date] = r.census

  // Union of dates that have any data, sorted ascending. Empty days are omitted.
  const dates = [...new Set([
    ...Object.keys(empeonByDate),
    ...Object.keys(skByDate),
    ...Object.keys(censusByDate),
  ])].sort()

  if (dates.length === 0) {
    return NextResponse.json({ error: 'No payroll data found in the selected date range.' }, { status: 404 })
  }

  const resolver = buildResolver(departments || [])
  const r2 = (n: number) => Math.round(n * 100) / 100
  const r1 = (n: number) => Math.round(n * 10) / 10

  const ppdRows: Record<string, string | number>[] = []
  const hoursRows: Record<string, string | number>[] = []

  for (const date of dates) {
    const census = censusByDate[date] ?? null
    const day: ReportDay = {
      date, dayNum: 0, dow: dowLabel(date),
      census, empeon: empeonByDate[date] ?? {}, shiftkey: skByDate[date] ?? {},
    }
    const c = computeDay(day, census, resolver)
    const cycleDay = getCycleForDate(date).dayNum
    const p = (h: number): string | number => (census ? r2(h / census) : '')

    ppdRows.push({
      Date: date, Day: day.dow, 'Cycle Day': cycleDay, Census: census ?? '',
      'RN PPD': p(c.rnHrs), 'LVN PPD': p(c.lvnHrs), 'RN/LVN Agency PPD': p(c.rnlvnAg), 'RN/LVN Combined PPD': p(c.rnlvnTotal),
      'CMA PPD': p(c.cmaHrs), 'CMA Agency PPD': p(c.cmaAg), 'RN/LVN/CMA Combined PPD': p(c.rnlvncma),
      'CNA PPD': p(c.cnaHrs), 'CNA Agency PPD': p(c.cnaAg), 'CNA + Agency PPD': p(c.cnaTotal),
      'Nursing Admin PPD': p(c.adminHrs), 'All Nursing PPD': p(c.allNursing),
    })
    hoursRows.push({
      Date: date, Day: day.dow, Census: census ?? '',
      'RN Reg': r1(c.effReg('RN')), 'RN OT': r1(c.effOT('RN')),
      'LVN Reg': r1(c.effReg('LVN')), 'LVN OT': r1(c.effOT('LVN')),
      'CMA Reg': r1(c.effReg('CMT')), 'CMA OT': r1(c.effOT('CMT')),
      'CNA Reg': r1(c.effReg('CNA')), 'CNA OT': r1(c.effOT('CNA')),
      'Nursing Admin Hrs': r1(c.adminHrs),
      'RN/LVN Agency': r1(c.rnlvnAg), 'CMA Agency': r1(c.cmaAg), 'CNA Agency': r1(c.cnaAg),
      'Total OT': r1(c.totalOT), 'Total Agency': r1(c.agencyTotal), 'All Nursing Hrs': r1(c.allNursing),
    })
  }

  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(ppdRows), 'PPD by Day')
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(hoursRows), 'Hours by Day')
  const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' })

  const fname = `${facility.name.replace(/\s+/g, '_')}_PPD_${start}_to_${end}.xlsx`
  return new NextResponse(new Uint8Array(buf), {
    status: 200,
    headers: {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': `attachment; filename="${fname}"`,
    },
  })
}
