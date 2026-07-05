import { NextRequest, NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabaseAdmin'

// Verifies a facility passcode server-side. The passcode is compared here (using
// the service-role key) and never sent to the browser.
export async function POST(req: NextRequest) {
  const { facilityId, passcode } = await req.json().catch(() => ({}))
  if (!facilityId || typeof passcode !== 'string') {
    return NextResponse.json({ ok: false }, { status: 400 })
  }

  const { data } = await supabaseAdmin
    .from('facilities')
    .select('passcode')
    .eq('id', facilityId)
    .single()

  const ok = !!data && data.passcode === passcode
  return NextResponse.json({ ok }, { status: ok ? 200 : 401 })
}
