import { NextRequest, NextResponse } from 'next/server'

// Verifies the admin passcode against the ADMIN_PASSCODE env var (server-only).
// No NEXT_PUBLIC exposure and no hardcoded fallback.
export async function POST(req: NextRequest) {
  const { passcode } = await req.json().catch(() => ({}))
  const expected = process.env.ADMIN_PASSCODE
  const ok = typeof passcode === 'string' && !!expected && passcode === expected
  return NextResponse.json({ ok }, { status: ok ? 200 : 401 })
}
