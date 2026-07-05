'use client'
import { useState, useEffect, useRef } from 'react'
import { supabase } from '@/lib/supabase'
import { getCycleForDate, shortDate, parseLocalNoon } from '@/lib/cycle'
import { ReportPreview } from '@/components/ReportPreview'
import { UploadZone } from '@/components/UploadZone'
import { ReportData } from '@/types'
import { format, addDays } from 'date-fns'
import jsPDF from 'jspdf'
import html2canvas from 'html2canvas'

type UploadStatus = 'idle' | 'uploading' | 'success' | 'error'

const P = { ink:'#1A1A18', sub:'#5F5E5A', mute:'#9A9890', line:'#E0DED6', panel:'#fff', blue:'#185FA5', blueBg:'#E6F1FB', blueBd:'#378ADD', red:'#A32D2D', amber:'#854F0B' }
const ppdC = (v: number, red: number) => v >= red ? P.red : v >= 3.0 ? P.amber : P.blue

export default function Home() {
  const [dash, setDash] = useState<any[]>([])
  const [dashLoading, setDashLoading] = useState(true)
  const [selectedFacility, setSelectedFacility] = useState<any>(null)
  const [passcode, setPasscode] = useState('')
  const [authed, setAuthed] = useState(false)
  const [authError, setAuthError] = useState('')
  const [unlocking, setUnlocking] = useState(false)

  // Default working date = yesterday (operator builds yesterday's report today)
  const yesterday = format(addDays(new Date(), -1), 'yyyy-MM-dd')
  const [uploadDate, setUploadDate] = useState(yesterday)

  const [empeonStatus, setEmpeonStatus] = useState<UploadStatus>('idle')
  const [empeonMsg, setEmpeonMsg] = useState('')
  const [shiftkeyStatus, setShiftkeyStatus] = useState<UploadStatus>('idle')
  const [shiftkeyMsg, setShiftkeyMsg] = useState('')

  const [census, setCensus] = useState<string>('')
  const [censusDate, setCensusDate] = useState(yesterday)
  const [censusSaved, setCensusSaved] = useState(false)

  // The working date drives Empeon upload, census, and the report focus day.
  const { cycleStart, cycleEnd, dayNum } = getCycleForDate(parseLocalNoon(uploadDate))
  const isCurrentCycle = getCycleForDate().cycleStart.getTime() === cycleStart.getTime()

  const [reportData, setReportData] = useState<ReportData | null>(null)
  const [loadingReport, setLoadingReport] = useState(false)
  const [generatingPDF, setGeneratingPDF] = useState(false)
  const [sendingEmail, setSendingEmail] = useState(false)
  const [emailMsg, setEmailMsg] = useState('')

  const reportRef = useRef<HTMLDivElement>(null)
  const editRef = useRef<HTMLDivElement>(null)

  // Public dashboard — no login required.
  useEffect(() => {
    fetch('/api/dashboard').then(r => r.json()).then(j => { setDash(j.facilities ?? []); setDashLoading(false) }).catch(() => setDashLoading(false))
  }, [])

  // Pre-load census from DB for the date
  useEffect(() => {
    if (!selectedFacility || !authed || !censusDate) return
    setCensus('')
    supabase.from('daily_census').select('census').eq('facility_id', selectedFacility.id).eq('date', censusDate).single().then(({ data }) => {
      if (data) setCensus(String(data.census))
    })
  }, [selectedFacility, authed, censusDate])

  function setWorkingDate(dateStr: string) {
    setUploadDate(dateStr)
    setCensusDate(dateStr)
    setReportData(null) // loaded report is for the old date — force a recompile
  }
  function shiftCycle(deltaCycles: number) {
    setWorkingDate(format(addDays(parseLocalNoon(uploadDate), deltaCycles * 14), 'yyyy-MM-dd'))
  }

  function handleSelectFacility(fac: any) {
    setSelectedFacility(fac)
    setAuthed(false)
    setPasscode('')
    setAuthError('')
    setReportData(null)
    setTimeout(() => editRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60)
  }

  async function handleAuth() {
    setUnlocking(true)
    setAuthError('')
    try {
      const res = await fetch('/api/facility-auth', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ facilityId: selectedFacility.id, passcode }),
      })
      const json = await res.json().catch(() => ({}))
      if (res.ok && json.ok) { setAuthed(true); setAuthError('') }
      else setAuthError('Incorrect passcode')
    } catch { setAuthError('Could not verify passcode') }
    setUnlocking(false)
  }

  async function handleEmpeonUpload(file: File) {
    setEmpeonStatus('uploading'); setEmpeonMsg('')
    const fd = new FormData()
    fd.append('file', file); fd.append('facilityId', selectedFacility.id); fd.append('date', uploadDate)
    const res = await fetch('/api/upload-empeon', { method: 'POST', body: fd })
    const json = await res.json()
    if (res.ok) { setEmpeonStatus('success'); setEmpeonMsg(`✓ ${json.rowsIngested} departments ingested`) }
    else { setEmpeonStatus('error'); setEmpeonMsg(json.error || 'Upload failed') }
  }

  async function handleShiftkeyUpload(file: File) {
    setShiftkeyStatus('uploading'); setShiftkeyMsg('')
    const fd = new FormData()
    fd.append('file', file); fd.append('facilityId', selectedFacility.id)
    const res = await fetch('/api/upload-shiftkey', { method: 'POST', body: fd })
    const json = await res.json()
    if (res.ok) { setShiftkeyStatus('success'); setShiftkeyMsg(`✓ ${json.rowsIngested} agency rows ingested`) }
    else { setShiftkeyStatus('error'); setShiftkeyMsg(json.error || 'Upload failed') }
  }

  async function handleSaveCensus() {
    const res = await fetch('/api/save-census', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ facilityId: selectedFacility.id, date: censusDate, census: parseInt(census) }),
    })
    if (res.ok) setCensusSaved(true)
  }

  async function handleLoadReport() {
    setLoadingReport(true)
    const res = await fetch(`/api/report-data?facilityId=${selectedFacility.id}&reportDate=${uploadDate}`)
    const data = await res.json()
    setReportData(data)
    setLoadingReport(false)
  }

  async function generatePDF(): Promise<string> {
    // Two fixed landscape pages captured separately (#page-1, #page-2).
    const pdf = new jsPDF({ orientation: 'landscape', unit: 'px', format: [1100, 850] })
    const ids = ['page-1', 'page-2']
    for (let i = 0; i < ids.length; i++) {
      const el = document.getElementById(ids[i])
      if (!el) continue
      const canvas = await html2canvas(el, { scale: 2, useCORS: true, logging: false })
      const img = canvas.toDataURL('image/png')
      if (i > 0) pdf.addPage([1100, 850], 'landscape')
      pdf.addImage(img, 'PNG', 0, 0, 1100, 850)
    }
    return pdf.output('datauristring').split(',')[1]
  }

  async function handleGeneratePDF() {
    setGeneratingPDF(true)
    const base64 = await generatePDF()
    const link = document.createElement('a')
    link.href = `data:application/pdf;base64,${base64}`
    link.download = `${selectedFacility.name.replace(/\s+/g,'_')}_Payroll_${uploadDate}.pdf`
    link.click()
    setGeneratingPDF(false)
  }

  async function handleGenerateAndSend() {
    setSendingEmail(true); setEmailMsg('')
    const base64 = await generatePDF()
    const res = await fetch('/api/send-report', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ facilityId: selectedFacility.id, pdfBase64: base64, reportDate: uploadDate }),
    })
    const json = await res.json()
    if (res.ok) setEmailMsg('✓ Report sent successfully')
    else setEmailMsg(`✗ ${json.error}`)
    setSendingEmail(false)
  }

  const s = {
    wrap: { minHeight:'100vh', background:'#F1EFE8', padding:'32px 24px', fontFamily:"'IBM Plex Sans',sans-serif" } as React.CSSProperties,
    card: { background:'#fff', border:'0.5px solid #E0DED6', borderRadius:8, padding:'24px', marginBottom:16 } as React.CSSProperties,
    label: { fontSize:11, fontWeight:600, letterSpacing:'0.07em', textTransform:'uppercase' as const, color:'#5F5E5A', marginBottom:6, display:'block' },
    input: { width:'100%', border:'0.5px solid #C8C6BE', borderRadius:4, padding:'8px 10px', fontSize:13, fontFamily:"'IBM Plex Sans',sans-serif", outline:'none' } as React.CSSProperties,
    btn: (color='#185FA5', bg='#E6F1FB') => ({ padding:'9px 18px', border:'none', borderRadius:4, fontSize:13, fontWeight:600, color, background:bg, cursor:'pointer', fontFamily:"'IBM Plex Sans',sans-serif" }) as React.CSSProperties,
    btnPrimary: { padding:'10px 22px', border:'none', borderRadius:4, fontSize:13, fontWeight:600, color:'#fff', background:'#185FA5', cursor:'pointer', fontFamily:"'IBM Plex Sans',sans-serif" } as React.CSSProperties,
  }

  return (
    <div style={s.wrap}>
      <div style={{ maxWidth:1000, margin:'0 auto' }}>

        {/* App header */}
        <div style={{ display:'flex', justifyContent:'space-between', alignItems:'flex-start', marginBottom:24 }}>
          <div>
            <div style={{ fontSize:22, fontWeight:600, letterSpacing:'-0.02em' }}>Payroll PPD</div>
            <div style={{ fontSize:12, color:P.mute, marginTop:3 }}>Daily nursing PPD dashboard &amp; report builder</div>
          </div>
          <a href="/admin" style={{ fontSize:12, color:P.mute, textDecoration:'none' }}>Admin →</a>
        </div>

        {/* ─────────── PUBLIC DASHBOARD ─────────── */}
        <div style={{ fontSize:11, fontWeight:600, letterSpacing:'0.07em', textTransform:'uppercase', color:P.sub, marginBottom:10 }}>Facilities — current cycle</div>
        <div style={{ display:'grid', gridTemplateColumns:'repeat(auto-fit, minmax(300px, 1fr))', gap:14, marginBottom:28 }}>
          {dashLoading && <div style={{ ...s.card, color:P.mute, fontSize:13 }}>Loading dashboard…</div>}
          {!dashLoading && dash.length === 0 && <div style={{ ...s.card, color:P.mute, fontSize:13 }}>No facilities found.</div>}
          {dash.map(f => (
            <DashCard key={f.id} f={f} selected={selectedFacility?.id === f.id} onOpen={() => handleSelectFacility(f)} />
          ))}
        </div>

        {/* ─────────── EDITING FLOW (login-gated) ─────────── */}
        <div ref={editRef}>
        {selectedFacility && !authed && (
          <div style={s.card}>
            <label style={s.label}>Passcode for {selectedFacility.name}</label>
            <div style={{ display:'flex', gap:10, alignItems:'center' }}>
              <input type="password" value={passcode} onChange={e => setPasscode(e.target.value)} onKeyDown={e => e.key==='Enter'&&handleAuth()} style={{ ...s.input, width:200 }} placeholder="Enter passcode" autoFocus />
              <button onClick={handleAuth} disabled={unlocking} style={s.btnPrimary}>{unlocking ? 'Checking…' : 'Unlock'}</button>
            </div>
            {authError && <div style={{ color:P.red, fontSize:12, marginTop:8 }}>{authError}</div>}
          </div>
        )}

        {selectedFacility && authed && (
          <>
            <div style={s.card}>
              <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:16 }}>
                <div style={{ fontSize:14, fontWeight:600 }}>{selectedFacility.name} — data entry</div>
                <div style={{ display:'flex', alignItems:'center', gap:8 }}>
                  <button onClick={() => shiftCycle(-1)} title="Previous cycle" style={{ border:'0.5px solid #C8C6BE', background:'#fff', borderRadius:4, padding:'2px 8px', fontSize:12, cursor:'pointer', color:P.sub }}>◀ Prev</button>
                  <div style={{ fontSize:12, color:P.sub }}>
                    Cycle {shortDate(format(cycleStart,'yyyy-MM-dd'))} – {shortDate(format(cycleEnd,'yyyy-MM-dd'))} &nbsp;·&nbsp; Day {dayNum} of 14
                    {!isCurrentCycle && <span style={{ marginLeft:8, fontSize:11, background:'#FBEEE6', color:'#8A4B1F', padding:'2px 7px', borderRadius:3, fontWeight:600 }}>Past cycle</span>}
                  </div>
                  <button onClick={() => shiftCycle(1)} title="Next cycle" style={{ border:'0.5px solid #C8C6BE', background:'#fff', borderRadius:4, padding:'2px 8px', fontSize:12, cursor:'pointer', color:P.sub }}>Next ▶</button>
                </div>
              </div>
              <div style={{ marginBottom:12 }}>
                <label style={s.label}>Working date (Empeon, census &amp; report)</label>
                <input type="date" value={uploadDate} onChange={e => setWorkingDate(e.target.value)} style={{ ...s.input, width:180 }} />
              </div>
              <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:12, marginBottom:16 }}>
                <UploadZone label="Empeon CSV" accept=".csv" onFile={handleEmpeonUpload} status={empeonStatus} message={empeonMsg} />
                <UploadZone label="ShiftKey XLS" accept=".xls,.xlsx" onFile={handleShiftkeyUpload} status={shiftkeyStatus} message={shiftkeyMsg} />
              </div>
              <div style={{ display:'flex', gap:10, alignItems:'flex-end' }}>
                <div style={{ flex:1 }}>
                  <label style={s.label}>Census for {uploadDate}</label>
                  <input type="number" value={census} onChange={e => { setCensus(e.target.value); setCensusSaved(false) }} style={{ ...s.input, width:120 }} placeholder="e.g. 66" />
                </div>
                <button onClick={handleSaveCensus} style={{ ...s.btn('#3B6D11','#EAF3DE'), marginBottom:0 }}>
                  {censusSaved ? '✓ Saved' : 'Save census'}
                </button>
              </div>
            </div>

            <div style={{ ...s.card, display:'flex', alignItems:'center', justifyContent:'space-between' }}>
              <div>
                <div style={{ fontSize:14, fontWeight:600 }}>Report preview</div>
                <div style={{ fontSize:11, color:P.mute, marginTop:2 }}>Focus day {shortDate(uploadDate)} — compiles the cycle containing it</div>
              </div>
              <button onClick={handleLoadReport} disabled={loadingReport} style={s.btnPrimary}>
                {loadingReport ? 'Loading…' : 'Compile report'}
              </button>
            </div>

            {reportData && (
              <>
                <div style={{ display:'flex', gap:10, marginBottom:16, justifyContent:'flex-end', alignItems:'center' }}>
                  {emailMsg && <span style={{ fontSize:12, color: emailMsg.startsWith('✓')?'#3B6D11':P.red }}>{emailMsg}</span>}
                  <button onClick={handleGeneratePDF} disabled={generatingPDF} style={s.btnPrimary}>
                    {generatingPDF ? 'Generating…' : '↓ Generate PDF'}
                  </button>
                  <button onClick={handleGenerateAndSend} disabled={sendingEmail} style={{ ...s.btn('#fff','#185FA5'), opacity: sendingEmail?0.6:1 }}>
                    {sendingEmail ? 'Sending…' : '✉ Generate & Send'}
                  </button>
                </div>
                <div style={{ border:'0.5px solid #E0DED6', borderRadius:8, overflow:'auto', background:'#F1EFE8', padding:12 }}>
                  <div ref={reportRef}>
                    <ReportPreview data={reportData} reportId="report-root" />
                  </div>
                </div>
              </>
            )}
          </>
        )}
        </div>
      </div>
    </div>
  )
}

// ── Dashboard card ─────────────────────────────────────
function DashCard({ f, selected, onOpen }: { f: any; selected: boolean; onOpen: () => void }) {
  const red = f.red ?? 3.5
  const avgColor = f.avg > 0 ? ppdC(f.avg, red) : P.mute
  return (
    <div onClick={onOpen} style={{ background:P.panel, border:`1px solid ${selected ? P.blueBd : P.line}`, borderRadius:8, padding:'16px 18px', cursor:'pointer', boxShadow: selected ? '0 0 0 3px #E6F1FB' : 'none', transition:'all 0.1s' }}>
      <div style={{ display:'flex', justifyContent:'space-between', alignItems:'flex-start' }}>
        <div style={{ fontSize:15, fontWeight:600 }}>{f.name}</div>
        <div style={{ fontSize:11, color:P.blue, background:P.blueBg, padding:'2px 8px', borderRadius:3, fontWeight:500 }}>Day {f.currentDay}/14</div>
      </div>
      <div style={{ fontSize:11, color:P.mute, marginTop:2 }}>Cycle {shortDate(f.cycleStart)} – {shortDate(f.cycleEnd)}</div>

      <div style={{ display:'flex', alignItems:'flex-end', gap:14, marginTop:14 }}>
        <div>
          <div style={{ fontSize:30, fontWeight:600, fontFamily:"'IBM Plex Mono',monospace", lineHeight:1, color:avgColor }}>{f.avg > 0 ? f.avg.toFixed(2) : '—'}</div>
          <div style={{ fontSize:9.5, color:P.mute, marginTop:4, textTransform:'uppercase', letterSpacing:'0.06em' }}>Cycle avg PPD</div>
        </div>
        <div style={{ flex:1 }}>
          <Sparkline series={f.series} red={red} />
        </div>
      </div>

      <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', marginTop:12, paddingTop:10, borderTop:`0.5px solid ${P.line}` }}>
        <div style={{ fontSize:11, color:P.sub }}>
          {f.latest?.dayNum ? <>Latest (day {f.latest.dayNum}): <b style={{ color: f.latest.ppd != null ? ppdC(f.latest.ppd, red) : P.mute }}>{f.latest.ppd != null ? f.latest.ppd.toFixed(2) : '—'}</b> · census {f.latest.census ?? '—'}</> : 'No data yet this cycle'}
        </div>
        <span style={{ fontSize:12, color:P.blue, fontWeight:600 }}>Open →</span>
      </div>
    </div>
  )
}

// ── PPD sparkline (completed days only) ────────────────
function Sparkline({ series, red }: { series: (number | null)[]; red: number }) {
  const w = 200, h = 40, pad = 4
  const maxY = Math.max(4.2, red + 0.3)
  const yFor = (v: number) => h - pad - (Math.min(v, maxY) / maxY) * (h - 2 * pad)
  const pts = series
    .map((v, i) => (v == null ? null : { x: pad + (i / 13) * (w - 2 * pad), y: v }))
    .filter((p): p is { x: number; y: number } => p !== null)
  const path = pts.map((p, i) => `${i ? 'L' : 'M'}${p.x.toFixed(1)},${yFor(p.y).toFixed(1)}`).join(' ')
  return (
    <svg width={w} height={h} style={{ display:'block' }}>
      <line x1={pad} y1={yFor(red)} x2={w - pad} y2={yFor(red)} stroke="#E7C9C9" strokeWidth="1" strokeDasharray="3 3" />
      {pts.length > 1 && <path d={path} fill="none" stroke={P.blueBd} strokeWidth="1.5" />}
      {pts.map((p, i) => <circle key={i} cx={p.x} cy={yFor(p.y)} r="2.2" fill={ppdC(p.y, red)} />)}
    </svg>
  )
}
