import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { buildReportData } from '@/lib/reportData'
import { summarizeCycle } from '@/lib/ppd'

// Public per-facility current-cycle summary for the home dashboard.
// No passcodes involved — safe to render before login.
export async function GET() {
  const { data: facilities, error } = await supabaseAdmin
    .from('facilities')
    .select('id, name, cms_id, ppd_red_threshold')
    .eq('active', true)
    .order('name')

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  const summaries = await Promise.all(
    (facilities ?? []).map(async (f) => {
      const data = await buildReportData(f.id)
      const s = summarizeCycle(data)
      return {
        id: f.id,
        name: f.name,
        cms_id: f.cms_id,
        red: f.ppd_red_threshold ?? 3.5,
        cycleStart: data.cycleStart,
        cycleEnd: data.cycleEnd,
        currentDay: data.currentDay,
        avg: s.avg,
        series: s.series,
        latest: s.latest,
      }
    })
  )

  return NextResponse.json({ facilities: summaries })
}
