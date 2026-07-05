import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { ALL_DEPARTMENTS, DEFAULT_ABSORB } from '@/lib/departments'

export async function POST() {
  const facilities = [
    { name: 'Chandler Nursing Center',   slug: 'chandler',   cms_id: '455910', passcode: 'CHANDLER_75758',   email_contacts: ['chana@greenlightec.com'], ppd_red_threshold: 3.5 },
    { name: 'Briarcliff Nursing Center', slug: 'briarcliff', cms_id: '',       passcode: 'BRIARCLIFF_75701', email_contacts: ['chana@greenlightec.com'], ppd_red_threshold: 3.8 },
    { name: 'Waco Healthcare and Rehabilitation',       slug: 'waco',       cms_id: '',       passcode: 'WACO_76708',       email_contacts: ['chana@greenlightec.com'], ppd_red_threshold: 3.5 },
  ]

  for (const fac of facilities) {
    const { data: existing } = await supabaseAdmin
      .from('facilities')
      .select('id')
      .eq('slug', fac.slug)
      .single()

    let facilityId = existing?.id

    if (!facilityId) {
      const { data: inserted } = await supabaseAdmin
        .from('facilities')
        .insert(fac)
        .select('id')
        .single()
      facilityId = inserted?.id
    }

    if (!facilityId) continue

    // Insert all departments as included by default, with default absorb targets.
    const deptRows = ALL_DEPARTMENTS.map(d => ({
      facility_id: facilityId,
      cc1_group: d.cc1_group,
      cc2_name: d.cc2_name,
      included: true,
      absorb_into: DEFAULT_ABSORB[d.cc2_name] ?? null,
    }))

    await supabaseAdmin
      .from('facility_departments')
      .upsert(deptRows, { onConflict: 'facility_id,cc2_name' })
  }

  return NextResponse.json({ success: true })
}