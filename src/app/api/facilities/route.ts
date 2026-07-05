import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabaseAdmin'

// Returns facilities WITHOUT the passcode column, so passcodes never reach the browser.
const SAFE_COLS = 'id, name, cms_id, slug, email_contacts, active, ppd_red_threshold'

export async function GET() {
  const { data, error } = await supabaseAdmin
    .from('facilities')
    .select(SAFE_COLS)
    .eq('active', true)
    .order('name')

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ facilities: data ?? [] })
}
