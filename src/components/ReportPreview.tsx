'use client'
import { ReportData } from '@/types'
import { NURSING_CORE, buildResolver, DeptResolver, orderAdminTags } from '@/lib/departments'
import { computeDay } from '@/lib/ppd'
import { shortDate } from '@/lib/cycle'
import { createContext, useContext } from 'react'

// ── Palette ────────────────────────────────────────────
const G = {
  ink:'#1A1A18', sub:'#5F5E5A', mute:'#9A9890', line:'#E0DED6', bg:'#FAFAF8',
  panel:'#fff', head:'#F1EFE8', sub2:'#F5F4F0', blue:'#185FA5', blueBg:'#E6F1FB',
  blueBd:'#378ADD', red:'#A32D2D', amber:'#854F0B',
}

// ── PPD color ──────────────────────────────────────────
// Red cutoff is per-facility (facilities.ppd_red_threshold); amber/blue are uniform.
const DEFAULT_RED = 3.5
function ppdColor(v: number, red: number = DEFAULT_RED): string {
  if (v >= red) return G.red
  if (v >= 3.00) return G.amber
  return G.blue
}
const RedContext = createContext<number>(DEFAULT_RED)

// ── Format helpers ─────────────────────────────────────
const fh = (n: number) => n === 0 ? '—' : n.toFixed(1)
const f2 = (n: number) => n === 0 ? '—' : n.toFixed(2)

// ── Shared cell styles ─────────────────────────────────
const cName: React.CSSProperties = { padding:'4px 12px', textAlign:'left', borderBottom:`0.5px solid ${G.line}`, fontFamily:'"IBM Plex Sans",sans-serif', fontSize:12 }
const cNum:  React.CSSProperties = { padding:'4px 12px', textAlign:'right', borderBottom:`0.5px solid ${G.line}`, fontFamily:'"IBM Plex Mono",monospace', fontSize:11 }

export function ReportPreview({ data, reportId }: { data: ReportData; reportId: string }) {
  const resolver = buildResolver(data.departments)
  const red = data.facility.ppd_red_threshold ?? DEFAULT_RED
  const today = data.days[data.currentDay - 1]
  const census = today?.census ?? null
  const computed = today ? computeDay(today, census, resolver) : null

  const cycleAvgCensus = data.days.filter(d => d.census).reduce((s, d, _, a) => s + (d.census || 0) / a.length, 0)
  const cycleAgency = data.days.reduce((sum, d) => sum + Object.values(d.shiftkey).reduce((a, b) => a + b, 0), 0)
  const trendDays = data.days.slice(0, data.currentDay)
  const allNursingPPD = trendDays.map(d => {
    const c = computeDay(d, d.census, resolver)
    return d.census ? c.allNursing / d.census : null
  }).filter((v): v is number => v !== null)
  const cycleAvgPPD = allNursingPPD.length ? allNursingPPD.reduce((a, b) => a + b, 0) / allNursingPPD.length : 0

  // ── nursing table row ──
  const ppdOf = (h: number) => census ? h / census : 0
  function nrow(name: string, reg: number, ot: number, ag: number, total: number, kind: ''|'sub'|'total'|'agency' = '', indent = false) {
    const p = ppdOf(total)
    const bold = kind === 'sub' || kind === 'total'
    const bg = kind === 'total' ? G.blueBg : kind === 'sub' ? G.sub2 : 'transparent'
    const nameColor = kind === 'total' ? G.blue : kind === 'agency' ? G.sub : G.ink
    const totColor = kind === 'total' ? G.blue : G.ink
    const pColor = ppdColor(p, red)
    const hideReg = kind === 'agency' || kind === 'sub'
    return (
      <tr key={name} style={{ background: bg, borderTop: kind === 'total' ? `1px solid ${G.blueBd}` : undefined }}>
        <td style={{ ...cName, paddingLeft: indent ? 24 : 12, color: nameColor, fontWeight: bold ? 600 : 400 }}>{name}</td>
        <td style={cNum}>{hideReg ? '—' : fh(reg)}</td>
        <td style={{ ...cNum, color: ot > 0 ? G.red : G.mute }}>{ot > 0 ? fh(ot) : '—'}</td>
        <td style={{ ...cNum, color: ag > 0 ? G.amber : G.mute }}>{ag > 0 ? fh(ag) : '—'}</td>
        <td style={{ ...cNum, fontWeight: bold ? 600 : 400, color: totColor }}>{fh(total)}</td>
        <td style={{ ...cNum, color: pColor, fontWeight: bold ? 600 : 400 }}>{p > 0 ? p.toFixed(2) : '—'}</td>
      </tr>
    )
  }
  const groupRow = (label: string) => (
    <tr key={'g' + label}><td colSpan={6} style={{ fontSize:9, fontWeight:600, letterSpacing:'0.06em', textTransform:'uppercase', color:G.mute, background:G.head, padding:'5px 12px 3px', borderBottom:`0.5px solid ${G.line}` }}>{label}</td></tr>
  )

  function nursingRows() {
    if (!computed) return null
    const c = computed
    const rows: React.ReactNode[] = []
    rows.push(groupRow('Licensed nursing'))
    rows.push(nrow('RN', c.effReg('RN'), c.effOT('RN'), 0, c.rnHrs))
    rows.push(nrow('LVN', c.effReg('LVN'), c.effOT('LVN'), 0, c.lvnHrs))
    rows.push(nrow('RN / LVN agency', 0, 0, c.rnlvnAg, c.rnlvnAg, 'agency', true))
    rows.push(nrow('RN / LVN Combined', 0, 0, 0, c.rnlvnTotal, 'sub'))
    rows.push(groupRow('Medication aides'))
    rows.push(nrow('CMA', c.effReg('CMT'), c.effOT('CMT'), 0, c.cmaHrs))
    rows.push(nrow('CMA agency', 0, 0, c.cmaAg, c.cmaAg, 'agency', true))
    rows.push(nrow('RN / LVN / CMA Combined', 0, 0, 0, c.rnlvncma, 'sub'))
    rows.push(groupRow('Aides'))
    rows.push(nrow('CNA', c.effReg('CNA'), c.effOT('CNA'), 0, c.cnaHrs))
    rows.push(nrow('CNA agency', 0, 0, c.cnaAg, c.cnaAg, 'agency', true))
    rows.push(nrow('CNA + CNA agency', 0, 0, 0, c.cnaTotal, 'sub'))
    const adminTags = orderAdminTags(c.adminTags) // hours-bearing admin only → zero rows hidden
    if (adminTags.length) {
      rows.push(groupRow('Nursing administration'))
      for (const t of adminTags) rows.push(nrow(t, c.effReg(t), c.effOT(t), 0, c.effReg(t) + c.effOT(t)))
      rows.push(nrow('Nursing Admin', 0, 0, 0, c.adminHrs, 'sub'))
    }
    const totalReg = ['RN','LVN','CMT','CNA', ...c.adminTags].reduce((s, t) => s + c.effReg(t), 0)
    const totalOt  = ['RN','LVN','CMT','CNA', ...c.adminTags].reduce((s, t) => s + c.effOT(t), 0)
    rows.push(nrow('All nursing', totalReg, totalOt, c.agencyTotal, c.allNursing, 'total'))
    return rows
  }

  // ── ancillary rows (+ All Admin total) ──
  const ANCILLARY_GROUPS = ['Housekeeping/Laundry', 'Dietary', 'Maintenance', 'Rehab', 'Activities', 'Social Service', 'Administration']
  function ancillaryRows() {
    const grouped: Record<string, { reg: number; ot: number }> = {}
    if (today) {
      for (const [cc2, hrs] of Object.entries(today.empeon)) {
        if (!resolver.active(cc2)) continue
        const group = resolver.rule(resolver.target(cc2)).cc1_group
        if (group === 'Nursing') continue
        if (!grouped[group]) grouped[group] = { reg: 0, ot: 0 }
        grouped[group].reg += hrs.reg
        grouped[group].ot += hrs.ot
      }
    }
    const rows: React.ReactNode[] = []
    let treg = 0, tot = 0
    for (const g of ANCILLARY_GROUPS) {
      const v = grouped[g]
      if (!v) continue
      treg += v.reg; tot += v.ot
      const total = v.reg + v.ot
      const p = census ? total / census : 0
      rows.push(
        <tr key={g}>
          <td style={cName}>{g}</td>
          <td style={cNum}>{fh(v.reg)}</td>
          <td style={{ ...cNum, color: v.ot > 0 ? G.red : G.mute }}>{v.ot > 0 ? fh(v.ot) : '—'}</td>
          <td style={{ ...cNum, color: G.mute }}>—</td>
          <td style={cNum}>{fh(total)}</td>
          <td style={{ ...cNum, color: G.mute }}>{p > 0 ? p.toFixed(2) : '—'}</td>
        </tr>
      )
    }
    const ttot = treg + tot
    const tp = census ? ttot / census : 0
    rows.push(
      <tr key="alladmin" style={{ background: G.head, borderTop: `1px solid ${G.mute}` }}>
        <td style={{ ...cName, fontWeight: 600 }}>All Admin</td>
        <td style={{ ...cNum, fontWeight: 600 }}>{fh(treg)}</td>
        <td style={{ ...cNum, fontWeight: 600, color: tot > 0 ? G.red : G.mute }}>{tot > 0 ? fh(tot) : '—'}</td>
        <td style={{ ...cNum, color: G.mute }}>—</td>
        <td style={{ ...cNum, fontWeight: 600 }}>{fh(ttot)}</td>
        <td style={{ ...cNum, fontWeight: 600 }}>{tp > 0 ? tp.toFixed(2) : '—'}</td>
      </tr>
    )
    return rows
  }

  const pageStyle: React.CSSProperties = {
    width: 1100, height: 850, background: G.bg, padding: '30px 40px', position: 'relative',
    overflow: 'hidden', boxSizing: 'border-box', fontFamily: "'IBM Plex Sans',sans-serif",
    fontSize: 13, color: G.ink, border: `0.5px solid ${G.line}`,
  }
  const thStyle: React.CSSProperties = { fontSize:9, fontWeight:600, letterSpacing:'0.05em', textTransform:'uppercase', color:G.mute, background:G.head, padding:'5px 12px', textAlign:'right', borderBottom:`0.5px solid ${G.line}`, whiteSpace:'nowrap' }
  const tableHead = (
    <thead><tr>
      <th style={{ ...thStyle, textAlign:'left' }}>Department</th>
      {['Reg','OT','Agency','Total','PPD'].map(h => <th key={h} style={thStyle}>{h}</th>)}
    </tr></thead>
  )

  return (
    <RedContext.Provider value={red}>
    <div id={reportId}>
      {/* ─────────── PAGE 1 ─────────── */}
      <div id="page-1" style={{ ...pageStyle, marginBottom: 24 }}>
        {/* header */}
        <div style={{ display:'flex', justifyContent:'space-between', alignItems:'flex-start', borderBottom:`2px solid ${G.ink}`, paddingBottom:10, marginBottom:14 }}>
          <div>
            <div style={{ fontSize:19, fontWeight:600, letterSpacing:'-0.02em' }}>{data.facility.name}</div>
            <div style={{ fontSize:12, color:G.sub, marginTop:2 }}>
              Payroll report &nbsp;·&nbsp; {today ? new Date(today.date + 'T12:00:00').toLocaleDateString('en-US', { weekday:'long', month:'long', day:'numeric', year:'numeric' }) : ''}
            </div>
          </div>
          <div style={{ textAlign:'right' }}>
            <div style={{ display:'inline-block', fontSize:11, fontWeight:500, padding:'3px 9px', borderRadius:3, background:G.blueBg, color:G.blue, marginBottom:4 }}>Cycle day {data.currentDay} of 14</div>
            <div style={{ fontSize:11, color:G.sub }}>Cycle {shortDate(data.cycleStart)} – {shortDate(data.cycleEnd)}{data.facility.cms_id ? ` · CMS ${data.facility.cms_id}` : ''}</div>
          </div>
        </div>

        {/* KPIs */}
        <div style={{ display:'grid', gridTemplateColumns:'repeat(4,1fr)', gap:10, marginBottom:14 }}>
          <KPI label="Census" value={census ?? '—'} sub={`Cycle avg ${cycleAvgCensus.toFixed(0)}`} />
          <KPI label="All nursing PPD" accent
               value={computed ? computed.ppd(computed.allNursing).toFixed(2) : '—'}
               valueColor={computed ? ppdColor(computed.ppd(computed.allNursing), red) : G.ink}
               sub={`Cycle avg ${cycleAvgPPD.toFixed(2)}`} />
          <KPI label="Total OT hours"
               value={computed && computed.totalOT > 0 ? computed.totalOT.toFixed(1) : '0.0'}
               valueColor={computed && computed.totalOT > 0 ? G.red : G.mute}
               sub="RN / LVN / CMA / CNA" />
          <AgencyKPI today={computed?.agencyTotal ?? 0} cycle={cycleAgency} />
        </div>

        {/* two columns */}
        <div style={{ display:'grid', gridTemplateColumns:'1.15fr 0.85fr', gap:14 }}>
          <div>
            <SectionLabel>Nursing — daily detail{today ? ` · ${shortDate(today.date)}` : ''}</SectionLabel>
            <Panel><table style={{ width:'100%', borderCollapse:'collapse' }}>{tableHead}<tbody>{nursingRows()}</tbody></table></Panel>
          </div>
          <div>
            <SectionLabel>Administration &amp; ancillary — daily detail</SectionLabel>
            <Panel><table style={{ width:'100%', borderCollapse:'collapse' }}>{tableHead}<tbody>{ancillaryRows()}</tbody></table></Panel>
          </div>
        </div>
      </div>

      {/* ─────────── PAGE 2 ─────────── */}
      <div id="page-2" style={pageStyle}>
        <div style={{ textAlign:'center', fontSize:10, letterSpacing:'0.1em', textTransform:'uppercase', color:G.mute, marginBottom:16 }}>Page 2 — PPD trend</div>
        <SectionLabel>PPD by category — full cycle grid</SectionLabel>
        <Panel><TrendGrid data={data} resolver={resolver} /></Panel>
        <div style={{ position:'absolute', bottom:24, left:40, right:40, borderTop:`0.5px solid ${G.line}`, paddingTop:8, fontSize:10, color:G.mute }}>
          {data.facility.name} &nbsp;·&nbsp; CMS ID: {data.facility.cms_id || '—'} &nbsp;·&nbsp; Cycle {shortDate(data.cycleStart)} – {shortDate(data.cycleEnd)}
        </div>
      </div>
    </div>
    </RedContext.Provider>
  )
}

// ── Sub-components ─────────────────────────────────────
function SectionLabel({ children }: { children: React.ReactNode }) {
  return <div style={{ fontSize:10, fontWeight:600, letterSpacing:'0.07em', textTransform:'uppercase', color:G.sub, marginBottom:7 }}>{children}</div>
}
function Panel({ children }: { children: React.ReactNode }) {
  return <div style={{ background:G.panel, border:`0.5px solid ${G.line}`, borderRadius:6, overflow:'hidden' }}>{children}</div>
}
function KPI({ label, value, sub, valueColor, accent }: { label: string; value: React.ReactNode; sub: string; valueColor?: string; accent?: boolean }) {
  return (
    <div style={{ background: accent ? G.blueBg : G.panel, border:`0.5px solid ${accent ? G.blueBd : G.line}`, borderRadius:6, padding:'9px 12px' }}>
      <div style={{ fontSize:9, fontWeight:600, letterSpacing:'0.07em', textTransform:'uppercase', color:G.mute, marginBottom:3 }}>{label}</div>
      <div style={{ fontSize:24, fontWeight:600, fontFamily:'"IBM Plex Mono",monospace', lineHeight:1, color: valueColor || G.ink }}>{value}</div>
      <div style={{ fontSize:9.5, color:G.mute, marginTop:4 }}>{sub}</div>
    </div>
  )
}
function AgencyKPI({ today, cycle }: { today: number; cycle: number }) {
  const line = (label: string, v: number) => (
    <div style={{ display:'flex', justifyContent:'space-between', alignItems:'baseline', marginTop:2 }}>
      <span style={{ fontSize:10, color:G.mute }}>{label}</span>
      <span style={{ fontSize:15, fontWeight:600, fontFamily:'"IBM Plex Mono",monospace', color: v > 0 ? G.amber : G.mute }}>{v > 0 ? v.toFixed(1) : '0.0'}</span>
    </div>
  )
  return (
    <div style={{ background:G.panel, border:`0.5px solid ${G.line}`, borderRadius:6, padding:'9px 12px' }}>
      <div style={{ fontSize:9, fontWeight:600, letterSpacing:'0.07em', textTransform:'uppercase', color:G.mute, marginBottom:3 }}>Agency hours</div>
      {line('Today', today)}
      {line('Cycle', cycle)}
    </div>
  )
}

// ── Page-2 PPD grid ────────────────────────────────────
function TrendGrid({ data, resolver }: { data: ReportData; resolver: DeptResolver }) {
  const red = useContext(RedContext)
  const days = data.days
  const todayIdx = data.currentDay - 1
  const dc = days.map(d => ({ d, c: computeDay(d, d.census, resolver) }))
  const ppdRow = (fn: (c: ReturnType<typeof computeDay>) => number) =>
    days.map((d, i) => d.census ? fn(dc[i].c) / d.census! : null)

  // Admin rows for the grid: the facility's configured own-row Nursing admin tags,
  // ordered DON-first. Fall back to any admin tags seen in the data.
  let adminRowTags = orderAdminTags(
    (data.departments || [])
      .filter(d => d.cc1_group === 'Nursing' && d.included && !d.absorb_into && !NURSING_CORE.includes(d.cc2_name))
      .map(d => d.cc2_name)
  )
  if (!adminRowTags.length) {
    adminRowTags = orderAdminTags([...new Set(dc.flatMap(x => x.c.adminTags))])
  }

  type Row = { label: string; type?: 'census'|'agency'|'sub'|'total'; group?: boolean; vals?: (number | null)[] }
  const rows: Row[] = [
    { label:'Census', type:'census', vals: days.map(d => d.census ?? null) },
    { label:'Licensed nursing', group:true },
    { label:'RN', vals: ppdRow(c => c.rnHrs) },
    { label:'LVN', vals: ppdRow(c => c.lvnHrs) },
    { label:'RN / LVN agency', type:'agency', vals: ppdRow(c => c.rnlvnAg) },
    { label:'RN / LVN Combined', type:'sub', vals: ppdRow(c => c.rnlvnTotal) },
    { label:'Medication aides', group:true },
    { label:'CMA', vals: ppdRow(c => c.cmaHrs) },
    { label:'CMA agency', type:'agency', vals: ppdRow(c => c.cmaAg) },
    { label:'RN / LVN / CMA Combined', type:'sub', vals: ppdRow(c => c.rnlvncma) },
    { label:'Aides', group:true },
    { label:'CNA', vals: ppdRow(c => c.cnaHrs) },
    { label:'CNA agency', type:'agency', vals: ppdRow(c => c.cnaAg) },
    { label:'CNA + CNA agency', type:'sub', vals: ppdRow(c => c.cnaTotal) },
    { label:'Nursing administration', group:true },
    ...adminRowTags.map(t => ({ label: t, vals: ppdRow(c => c.effReg(t) + c.effOT(t)) })),
    { label:'Nursing Admin', type:'sub', vals: ppdRow(c => c.adminHrs) },
    { label:'All nursing', type:'total', vals: ppdRow(c => c.allNursing) },
  ]

  const mean = (a: (number | null)[]) => { const v = a.filter((x): x is number => x != null); return v.length ? v.reduce((s, x) => s + x, 0) / v.length : null }
  const N = 14
  const gth: React.CSSProperties = { fontSize:8.5, fontWeight:600, textTransform:'uppercase', color:G.mute, background:G.head, padding:'4px 3px', textAlign:'center', borderBottom:`0.5px solid ${G.line}`, lineHeight:1.25 }
  const gtd: React.CSSProperties = { fontSize:10, padding:'4px 3px', textAlign:'center', borderBottom:`0.5px solid ${G.line}`, fontFamily:'"IBM Plex Mono",monospace' }

  return (
    <table style={{ width:'100%', borderCollapse:'collapse' }}>
      <thead>
        <tr>
          <th style={{ ...gth, textAlign:'left', paddingLeft:12, minWidth:130 }}></th>
          {days.map((d, i) => (
            <th key={i} style={{ ...gth, background: i===todayIdx?G.blueBg:G.head, color: i===todayIdx?G.blue:G.mute }}>{d.dow}<br/>{shortDate(d.date)}</th>
          ))}
          <th style={{ ...gth, background:G.sub2 }}>Avg</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r, ri) => {
          if (r.group) return <tr key={ri}><td colSpan={N + 2} style={{ fontSize:9, fontWeight:600, textTransform:'uppercase', letterSpacing:'0.05em', color:G.mute, background:G.head, padding:'4px 12px 3px', borderBottom:`0.5px solid ${G.line}` }}>{r.label}</td></tr>
          const vals = r.vals!
          const isTotal = r.type==='total', isSub = r.type==='sub', isAgency = r.type==='agency', isCensus = r.type==='census'
          const rowBg = isTotal ? G.blueBg : isSub ? G.sub2 : 'transparent'
          const avg = mean(vals)
          return (
            <tr key={ri} style={{ background: rowBg }}>
              <td style={{ ...gtd, textAlign:'left', paddingLeft: isAgency ? 22 : 12, fontFamily:'"IBM Plex Sans",sans-serif', fontSize: isAgency ? 10 : 11, color: isAgency ? G.sub : G.ink, fontWeight: isSub || isTotal ? 600 : 400 }}>{r.label}</td>
              {vals.map((v, i) => {
                const isToday = i === todayIdx
                const disp = v == null ? '—' : isCensus ? Math.round(v) : (v === 0 ? '—' : v.toFixed(2))
                const color = v == null ? G.line : isTotal ? ppdColor(v, red) : isAgency && v > 0 ? G.amber : G.ink
                return <td key={i} style={{ ...gtd, background: isToday ? (isTotal ? '#D6E7F8' : G.blueBg) : undefined, color, fontWeight: isSub || isTotal ? 600 : 400 }}>{disp}</td>
              })}
              <td style={{ ...gtd, background:G.sub2, fontWeight:600, color: isTotal && avg != null ? ppdColor(avg, red) : G.ink }}>{avg == null ? '—' : isCensus ? Math.round(avg) : avg.toFixed(2)}</td>
            </tr>
          )
        })}
      </tbody>
    </table>
  )
}
