'use client'
import { useState, useEffect } from 'react'
import { supabase } from '@/lib/supabase'
import { ALL_DEPARTMENTS, CATEGORIES, DEFAULT_ABSORB } from '@/lib/departments'

const C = {
  bg: '#F7F5EE', bgStrip: '#F1EFE8', white: '#fff',
  border: '#E0DED6', borderMid: '#DDD9CF',
  text: '#2C2C2A', textSoft: '#3A3A38', textMuted: '#888780', textFaint: '#A8A69E',
  blue: '#185FA5', blueLight: '#E6F1FB', green: '#3B6D11',
}

export default function AdminPage() {
  const [authed, setAuthed] = useState(false)
  const [pw, setPw] = useState('')
  const [authErr, setAuthErr] = useState('')
  const [facilities, setFacilities] = useState<any[]>([])
  const [selected, setSelected] = useState<any>(null)
  const [depts, setDepts] = useState<any[]>([])
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)

  // ── Excel PPD export (date range, up to 2 years back) ──
  const localISO = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  const now = new Date()
  const todayISO = localISO(now)
  const minExportISO = localISO(new Date(now.getFullYear() - 2, now.getMonth(), now.getDate()))
  const [exportStart, setExportStart] = useState(localISO(new Date(now.getFullYear(), now.getMonth() - 3, now.getDate())))
  const [exportEnd, setExportEnd] = useState(todayISO)
  const [exporting, setExporting] = useState(false)
  const [exportMsg, setExportMsg] = useState('')

  async function handleExport() {
    setExporting(true)
    setExportMsg('')
    try {
      const res = await fetch(`/api/export-ppd?facilityId=${selected.id}&start=${exportStart}&end=${exportEnd}`)
      if (!res.ok) {
        const j = await res.json().catch(() => ({}))
        setExportMsg(j.error || 'Export failed')
        setExporting(false)
        return
      }
      const blob = await res.blob()
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `${selected.name.replace(/\s+/g, '_')}_PPD_${exportStart}_to_${exportEnd}.xlsx`
      a.click()
      URL.revokeObjectURL(url)
      setExportMsg('✓ Downloaded')
    } catch {
      setExportMsg('Export failed')
    }
    setExporting(false)
  }

  async function handleAuth() {
    setAuthErr('')
    try {
      const res = await fetch('/api/admin-auth', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ passcode: pw }),
      })
      const json = await res.json().catch(() => ({}))
      if (res.ok && json.ok) setAuthed(true)
      else setAuthErr('Incorrect passcode')
    } catch { setAuthErr('Could not verify passcode') }
  }

  useEffect(() => {
    if (!authed) return
    fetch('/api/facilities').then(r => r.json()).then(j => { if (j.facilities) setFacilities(j.facilities) })
  }, [authed])

  // Load config and merge with the known tag set so newly added tags appear
  // (defaulting to included, their default category + absorb target).
  useEffect(() => {
    if (!selected) return
    supabase.from('facility_departments').select('*').eq('facility_id', selected.id).then(({ data }) => {
      const rows = (data ?? []) as any[]
      const byName = new Map(rows.map(r => [r.cc2_name, r]))
      const merged = rows.map(r => ({ ...r, absorb_into: r.absorb_into ?? null }))
      for (const d of ALL_DEPARTMENTS) {
        if (!byName.has(d.cc2_name)) {
          merged.push({ id: null, facility_id: selected.id, cc1_group: d.cc1_group, cc2_name: d.cc2_name, included: true, absorb_into: DEFAULT_ABSORB[d.cc2_name] ?? null })
        }
      }
      setDepts(merged)
      setSaved(false)
    })
  }, [selected])

  function updateDept(cc2_name: string, patch: any) {
    setDepts(prev => prev.map(d => d.cc2_name === cc2_name ? { ...d, ...patch } : d))
    setSaved(false)
  }

  async function saveDepts() {
    setSaving(true)
    const rows = depts.map(d => ({ facility_id: d.facility_id, cc1_group: d.cc1_group, cc2_name: d.cc2_name, included: d.included, absorb_into: d.absorb_into }))
    await supabase.from('facility_departments').upsert(rows, { onConflict: 'facility_id,cc2_name' })
    setSaving(false)
    setSaved(true)
  }

  async function saveContacts(contacts: string) {
    const arr = contacts.split(',').map(s => s.trim()).filter(Boolean)
    await supabase.from('facilities').update({ email_contacts: arr }).eq('id', selected.id)
    setSelected((prev: any) => ({ ...prev, email_contacts: arr }))
  }

  const card: React.CSSProperties = { background: C.white, border: `0.5px solid ${C.border}`, borderRadius: 10, padding: '20px 24px', marginBottom: 12 }
  const labelStyle: React.CSSProperties = { fontSize: 11, fontWeight: 600, letterSpacing: '0.07em', textTransform: 'uppercase', color: C.textMuted, marginBottom: 6, display: 'block' }
  const inputStyle: React.CSSProperties = { width: '100%', border: `0.5px solid ${C.borderMid}`, borderRadius: 6, padding: '8px 10px', fontSize: 13, fontFamily: "'IBM Plex Sans',sans-serif", outline: 'none', background: '#FAFAF8', color: C.text }
  const btnPrimary: React.CSSProperties = { padding: '9px 20px', border: 'none', borderRadius: 6, fontSize: 13, fontWeight: 600, color: '#fff', background: C.blue, cursor: 'pointer', fontFamily: "'IBM Plex Sans',sans-serif" }
  const selectStyle: React.CSSProperties = { border: `0.5px solid ${C.borderMid}`, borderRadius: 5, padding: '4px 6px', fontSize: 12, fontFamily: "'IBM Plex Sans',sans-serif", background: '#FAFAF8', color: C.text }

  const TopBar = () => (
    <div style={{ background: C.white, borderBottom: `0.5px solid ${C.border}`, padding: '0 28px', height: 48, display: 'flex', alignItems: 'center', justifyContent: 'space-between', position: 'sticky' as const, top: 0, zIndex: 10 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
        <div style={{ width: 26, height: 26, background: C.blue, borderRadius: 6, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
            <line x1="18" y1="20" x2="18" y2="10" /><line x1="12" y1="20" x2="12" y2="4" /><line x1="6" y1="20" x2="6" y2="14" />
          </svg>
        </div>
        <span style={{ fontSize: 14, fontWeight: 500, color: C.text, letterSpacing: '-0.01em' }}>Payroll PPD Report</span>
        <span style={{ fontSize: 12, color: C.textFaint }}>— Admin</span>
      </div>
      <a href="/" style={{ fontSize: 12, color: C.textMuted, textDecoration: 'none' }}>← Back to app</a>
    </div>
  )

  if (!authed) return (
    <div style={{ minHeight: '100vh', background: C.bg, fontFamily: "'IBM Plex Sans',sans-serif" }}>
      <TopBar />
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: 'calc(100vh - 48px)' }}>
        <div style={{ ...card, width: 320, marginBottom: 0 }}>
          <div style={{ fontSize: 15, fontWeight: 500, color: C.text, marginBottom: 16 }}>Admin access</div>
          <label style={labelStyle}>Passcode</label>
          <input type="password" value={pw} onChange={e => setPw(e.target.value)} onKeyDown={e => e.key === 'Enter' && handleAuth()} style={inputStyle} placeholder="Enter admin passcode" />
          <button onClick={handleAuth} style={{ ...btnPrimary, marginTop: 12, width: '100%' }}>Enter</button>
          {authErr && <div style={{ color: '#A32D2D', fontSize: 12, marginTop: 10 }}>{authErr}</div>}
        </div>
      </div>
    </div>
  )

  const targetOptions = depts.filter(d => d.included).map(d => d.cc2_name).sort()

  return (
    <div style={{ minHeight: '100vh', background: C.bg, fontFamily: "'IBM Plex Sans',sans-serif" }}>
      <TopBar />
      <div style={{ maxWidth: 860, margin: '0 auto', padding: '24px 24px' }}>

        <div style={card}>
          <label style={labelStyle}>Select facility</label>
          <div style={{ display: 'flex', gap: 8 }}>
            {facilities.map(f => (
              <button key={f.id} onClick={() => setSelected(f)} style={{ padding: '8px 16px', border: 'none', borderRadius: 6, fontSize: 13, fontWeight: 500, cursor: 'pointer', fontFamily: "'IBM Plex Sans',sans-serif", background: selected?.id === f.id ? C.blue : C.blueLight, color: selected?.id === f.id ? '#fff' : C.blue, transition: 'all 0.1s' }}>
                {f.name}
              </button>
            ))}
          </div>
        </div>

        {selected && (
          <>
            <div style={card}>
              <div style={{ fontSize: 14, fontWeight: 500, color: C.text, marginBottom: 12 }}>Email contacts</div>
              <label style={labelStyle}>Comma-separated addresses</label>
              <div style={{ display: 'flex', gap: 10 }}>
                <input defaultValue={selected.email_contacts?.join(', ')} id="contacts-input" style={inputStyle} placeholder="email1@example.com, email2@example.com" />
                <button onClick={() => saveContacts((document.getElementById('contacts-input') as HTMLInputElement).value)} style={{ ...btnPrimary, whiteSpace: 'nowrap' }}>Save</button>
              </div>
            </div>

            <div style={card}>
              <div style={{ fontSize: 14, fontWeight: 500, color: C.text, marginBottom: 4 }}>Export payroll PPD (Excel)</div>
              <div style={{ fontSize: 11, color: C.textFaint, marginBottom: 14, lineHeight: 1.6 }}>
                Download per-day PPD and hours for <b>{selected.name}</b> over a date range (up to 2 years back).
                The workbook has two sheets — <b>PPD by Day</b> and <b>Hours by Day</b>. Days with no data are omitted.
              </div>
              <div style={{ display: 'flex', gap: 12, alignItems: 'flex-end', flexWrap: 'wrap' }}>
                <div>
                  <label style={labelStyle}>Start date</label>
                  <input type="date" value={exportStart} min={minExportISO} max={exportEnd} onChange={e => setExportStart(e.target.value)} style={{ ...inputStyle, width: 170 }} />
                </div>
                <div>
                  <label style={labelStyle}>End date</label>
                  <input type="date" value={exportEnd} min={exportStart} max={todayISO} onChange={e => setExportEnd(e.target.value)} style={{ ...inputStyle, width: 170 }} />
                </div>
                <button onClick={handleExport} disabled={exporting} style={{ ...btnPrimary, whiteSpace: 'nowrap', opacity: exporting ? 0.6 : 1 }}>
                  {exporting ? 'Exporting…' : '↓ Export Excel'}
                </button>
                {exportMsg && <span style={{ fontSize: 12, color: exportMsg.startsWith('✓') ? C.green : '#A32D2D' }}>{exportMsg}</span>}
              </div>
            </div>

            <div style={card}>
              <div style={{ fontSize: 14, fontWeight: 500, color: C.text, marginBottom: 8 }}>Facility passcode</div>
              <div style={{ fontSize: 12, color: C.textFaint }}>Passcodes are stored in Supabase and never sent to the browser. To view or change one, edit the <code style={{ background: C.bgStrip, padding: '2px 6px', borderRadius: 3, fontSize: 12 }}>passcode</code> column in Supabase → facilities table.</div>
            </div>

            <div style={card}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                <div style={{ fontSize: 14, fontWeight: 500, color: C.text }}>Active departments &amp; mapping</div>
                <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
                  {saved && <span style={{ fontSize: 12, color: C.green }}>✓ Saved</span>}
                  <button onClick={saveDepts} disabled={saving} style={btnPrimary}>{saving ? 'Saving…' : 'Save changes'}</button>
                </div>
              </div>
              <div style={{ fontSize: 11, color: C.textFaint, marginBottom: 16, lineHeight: 1.6 }}>
                Un-check to exclude a tag from reports entirely. <b>Category</b> moves it to another section.
                <b> Absorb into</b> folds its hours into another tag&apos;s line (it no longer shows separately).
              </div>
              {CATEGORIES.map(group => {
                const groupDepts = depts.filter(d => d.cc1_group === group).sort((a, b) => a.cc2_name.localeCompare(b.cc2_name))
                if (!groupDepts.length) return null
                return (
                  <div key={group} style={{ marginBottom: 18 }}>
                    <div style={{ fontSize: 10, fontWeight: 600, textTransform: 'uppercase' as const, letterSpacing: '0.07em', color: C.textFaint, marginBottom: 8 }}>{group}</div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                      {groupDepts.map(d => (
                        <div key={d.cc2_name} style={{ display: 'grid', gridTemplateColumns: '20px 1fr 150px 190px', alignItems: 'center', gap: 10, padding: '5px 8px', borderRadius: 6, background: d.included ? C.white : C.bgStrip, border: `0.5px solid ${C.borderMid}`, opacity: d.included ? 1 : 0.6 }}>
                          <input type="checkbox" checked={d.included} onChange={() => updateDept(d.cc2_name, { included: !d.included })} style={{ accentColor: C.blue }} />
                          <span style={{ fontSize: 13, color: d.absorb_into ? C.textMuted : C.text, textDecoration: d.absorb_into ? 'line-through' : 'none' }}>{d.cc2_name}</span>
                          <select value={d.cc1_group} onChange={e => updateDept(d.cc2_name, { cc1_group: e.target.value })} disabled={!d.included} style={selectStyle}>
                            {CATEGORIES.map(c => <option key={c} value={c}>{c}</option>)}
                          </select>
                          <select value={d.absorb_into ?? ''} onChange={e => updateDept(d.cc2_name, { absorb_into: e.target.value || null })} disabled={!d.included} style={selectStyle}>
                            <option value="">— own row —</option>
                            {targetOptions.filter(t => t !== d.cc2_name).map(t => <option key={t} value={t}>absorb into {t}</option>)}
                          </select>
                        </div>
                      ))}
                    </div>
                  </div>
                )
              })}
            </div>
          </>
        )}
      </div>
    </div>
  )
}
