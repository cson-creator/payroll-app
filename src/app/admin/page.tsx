'use client'
import { useState, useEffect } from 'react'
import { supabase } from '@/lib/supabase'
import { ALL_DEPARTMENTS, CATEGORIES, DEFAULT_ABSORB } from '@/lib/departments'

type DeptRow = {
  id: string | null
  facility_id: string
  cc1_group: string
  cc2_name: string
  included: boolean
  absorb_into: string | null
}

export default function AdminPage() {
  const [authed, setAuthed] = useState(false)
  const [pw, setPw] = useState('')
  const [authErr, setAuthErr] = useState('')
  const [facilities, setFacilities] = useState<any[]>([])
  const [selected, setSelected] = useState<any>(null)
  const [depts, setDepts] = useState<DeptRow[]>([])
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)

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
    fetch('/api/facilities').then(r => r.json()).then(j => setFacilities(j.facilities ?? []))
  }, [authed])

  // Load config and merge with the known-department set so newly added canonical
  // tags always appear (defaulting to included, their default category + absorb).
  useEffect(() => {
    if (!selected) return
    supabase.from('facility_departments').select('*').eq('facility_id', selected.id).then(({ data }) => {
      const rows = (data ?? []) as DeptRow[]
      const byName = new Map(rows.map(r => [r.cc2_name, r]))
      const merged: DeptRow[] = rows.map(r => ({ ...r, absorb_into: r.absorb_into ?? null }))
      for (const d of ALL_DEPARTMENTS) {
        if (!byName.has(d.cc2_name)) {
          merged.push({
            id: null,
            facility_id: selected.id,
            cc1_group: d.cc1_group,
            cc2_name: d.cc2_name,
            included: true,
            absorb_into: DEFAULT_ABSORB[d.cc2_name] ?? null,
          })
        }
      }
      setDepts(merged)
      setSaved(false)
    })
  }, [selected])

  function updateDept(cc2_name: string, patch: Partial<DeptRow>) {
    setDepts(prev => prev.map(d => d.cc2_name === cc2_name ? { ...d, ...patch } : d))
    setSaved(false)
  }

  async function saveDepts() {
    setSaving(true)
    const rows = depts.map(d => ({
      facility_id: d.facility_id,
      cc1_group: d.cc1_group,
      cc2_name: d.cc2_name,
      included: d.included,
      absorb_into: d.absorb_into,
    }))
    await supabase.from('facility_departments').upsert(rows, { onConflict: 'facility_id,cc2_name' })
    setSaving(false)
    setSaved(true)
  }

  async function saveContacts(contacts: string) {
    const arr = contacts.split(',').map(s => s.trim()).filter(Boolean)
    await supabase.from('facilities').update({ email_contacts: arr }).eq('id', selected.id)
    setSelected((prev: any) => ({ ...prev, email_contacts: arr }))
  }

  const s = {
    wrap: { minHeight:'100vh', background:'#F1EFE8', padding:'32px 24px', fontFamily:"'IBM Plex Sans',sans-serif" },
    card: { background:'#fff', border:'0.5px solid #E0DED6', borderRadius:8, padding:'24px', marginBottom:16 },
    label: { fontSize:11, fontWeight:600 as const, letterSpacing:'0.07em', textTransform:'uppercase' as const, color:'#5F5E5A', marginBottom:6, display:'block' as const },
    input: { width:'100%', border:'0.5px solid #C8C6BE', borderRadius:4, padding:'8px 10px', fontSize:13, fontFamily:"'IBM Plex Sans',sans-serif", outline:'none' },
    btn: { padding:'9px 18px', border:'none', borderRadius:4, fontSize:13, fontWeight:600 as const, color:'#fff', background:'#185FA5', cursor:'pointer', fontFamily:"'IBM Plex Sans',sans-serif" },
    select: { border:'0.5px solid #C8C6BE', borderRadius:4, padding:'4px 6px', fontSize:12, fontFamily:"'IBM Plex Sans',sans-serif", background:'#fff' } as React.CSSProperties,
  }

  if (!authed) return (
    <div style={{ ...s.wrap, display:'flex', alignItems:'center', justifyContent:'center' }}>
      <div style={{ ...s.card, width:320 }}>
        <div style={{ fontSize:16, fontWeight:600, marginBottom:16 }}>Admin access</div>
        <input type="password" value={pw} onChange={e => setPw(e.target.value)} onKeyDown={e => e.key==='Enter'&&handleAuth()} style={s.input} placeholder="Admin passcode" />
        <button onClick={handleAuth} style={{ ...s.btn, marginTop:12, width:'100%' }}>Enter</button>
        {authErr && <div style={{ color:'#A32D2D', fontSize:12, marginTop:10 }}>{authErr}</div>}
      </div>
    </div>
  )

  // Absorb targets: any included tag other than the row itself.
  const targetOptions = depts.filter(d => d.included).map(d => d.cc2_name).sort()

  return (
    <div style={s.wrap}>
      <div style={{ maxWidth:940, margin:'0 auto' }}>
        <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:24 }}>
          <div style={{ fontSize:18, fontWeight:600 }}>Admin — Facility configuration</div>
          <a href="/" style={{ fontSize:12, color:'#9A9890', textDecoration:'none' }}>← Back to app</a>
        </div>

        <div style={s.card}>
          <label style={s.label}>Select facility</label>
          <div style={{ display:'flex', gap:10 }}>
            {facilities.map(f => (
              <button key={f.id} onClick={() => setSelected(f)} style={{ padding:'8px 16px', border:'none', borderRadius:4, fontSize:13, fontWeight:600, cursor:'pointer', background: selected?.id===f.id?'#185FA5':'#E6F1FB', color: selected?.id===f.id?'#fff':'#185FA5' }}>
                {f.name}
              </button>
            ))}
          </div>
        </div>

        {selected && (
          <>
            {/* Email contacts */}
            <div style={s.card}>
              <div style={{ fontSize:14, fontWeight:600, marginBottom:12 }}>Email contacts</div>
              <label style={s.label}>Comma-separated email addresses</label>
              <div style={{ display:'flex', gap:10 }}>
                <input defaultValue={selected.email_contacts?.join(', ')} id="contacts-input" style={s.input} placeholder="email1@example.com, email2@example.com" />
                <button onClick={() => saveContacts((document.getElementById('contacts-input') as HTMLInputElement).value)} style={{ ...s.btn, whiteSpace:'nowrap' }}>Save</button>
              </div>
            </div>

            {/* Facility passcode */}
            <div style={s.card}>
              <div style={{ fontSize:14, fontWeight:600, marginBottom:8 }}>Facility passcode</div>
              <div style={{ fontSize:12, color:'#9A9890' }}>Passcodes are stored in Supabase and are never sent to the browser. To view or change one, edit the <code style={{ background:'#F1EFE8', padding:'2px 6px', borderRadius:3 }}>passcode</code> column in Supabase → facilities table.</div>
            </div>

            {/* Department mapping */}
            <div style={s.card}>
              <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:8 }}>
                <div style={{ fontSize:14, fontWeight:600 }}>Active departments &amp; mapping</div>
                <div style={{ display:'flex', gap:10, alignItems:'center' }}>
                  {saved && <span style={{ fontSize:12, color:'#3B6D11' }}>✓ Saved</span>}
                  <button onClick={saveDepts} disabled={saving} style={s.btn}>{saving ? 'Saving…' : 'Save changes'}</button>
                </div>
              </div>
              <div style={{ fontSize:11, color:'#9A9890', marginBottom:16 }}>
                Un-check a tag to exclude it from reports entirely. <b>Category</b> moves a tag to a different section.
                <b> Absorb into</b> folds this tag&apos;s hours into another tag&apos;s line (it no longer shows separately).
              </div>

              {CATEGORIES.map(group => {
                const groupDepts = depts.filter(d => d.cc1_group === group).sort((a, b) => a.cc2_name.localeCompare(b.cc2_name))
                if (!groupDepts.length) return null
                return (
                  <div key={group} style={{ marginBottom:18 }}>
                    <div style={{ fontSize:11, fontWeight:600, textTransform:'uppercase', letterSpacing:'0.07em', color:'#9A9890', marginBottom:8 }}>{group}</div>
                    <div style={{ display:'flex', flexDirection:'column', gap:6 }}>
                      {groupDepts.map(d => (
                        <div key={d.cc2_name} style={{ display:'grid', gridTemplateColumns:'22px 1fr 150px 200px', alignItems:'center', gap:10, padding:'4px 8px', borderRadius:4, background: d.included?'#fff':'#F7F6F2', border:'0.5px solid #E0DED6', opacity: d.included?1:0.6 }}>
                          <input type="checkbox" checked={d.included} onChange={() => updateDept(d.cc2_name, { included: !d.included })} style={{ accentColor:'#185FA5' }} />
                          <span style={{ fontSize:13, fontWeight: d.absorb_into ? 400 : 500, color: d.absorb_into ? '#9A9890' : '#1A1A18', textDecoration: d.absorb_into ? 'line-through' : 'none' }}>{d.cc2_name}</span>
                          <select value={d.cc1_group} onChange={e => updateDept(d.cc2_name, { cc1_group: e.target.value })} style={s.select} disabled={!d.included}>
                            {CATEGORIES.map(c => <option key={c} value={c}>{c}</option>)}
                          </select>
                          <select value={d.absorb_into ?? ''} onChange={e => updateDept(d.cc2_name, { absorb_into: e.target.value || null })} style={s.select} disabled={!d.included}>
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
