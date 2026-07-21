import { NextRequest, NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { isEditableDate } from '@/lib/cycle'

export async function POST(req: NextRequest) {
  const { facilityId, date, census } = await req.json()

  if (!facilityId || !date || census == null) {
    return NextResponse.json({ error: 'Missing required fields' }, { status: 400 })
  }

  if (!isEditableDate(date)) {
    return NextResponse.json({ error: 'That date is in a closed (read-only) payroll cycle and cannot be edited.' }, { status: 403 })
  }

  const { error } = await supabaseAdmin
    .from('daily_census')
    .upsert({ facility_id: facilityId, date, census: Number(census) }, { onConflict: 'facility_id,date' })

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  return NextResponse.json({ success: true })
}