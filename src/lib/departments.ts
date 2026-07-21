// Department taxonomy + facility-config helpers.
// Category membership is data (facility_departments), not code. These constants
// define the canonical nursing structure and sensible defaults only.

export const CATEGORIES = [
  'Nursing',
  'Rehab',
  'Dietary',
  'Housekeeping/Laundry',
  'Maintenance',
  'Administration',
  'Activities',
  'Social Service',
] as const

// Known department tags, grouped. This is the seed/default set — the authoritative
// per-facility config lives in the facility_departments table (category, included,
// absorb_into). New tags an admin adds are still respected at report time.
export const ALL_DEPARTMENTS: { cc1_group: string; cc2_name: string }[] = [
  // Nursing — licensed / med aide / aide
  { cc1_group: 'Nursing', cc2_name: 'RN' },
  { cc1_group: 'Nursing', cc2_name: 'LVN' },
  { cc1_group: 'Nursing', cc2_name: 'CMT' },
  { cc1_group: 'Nursing', cc2_name: 'CMA' },
  { cc1_group: 'Nursing', cc2_name: 'QMA' },
  { cc1_group: 'Nursing', cc2_name: 'CNA' },
  // Nursing — administration (broken out; DON before ADON)
  { cc1_group: 'Nursing', cc2_name: 'DON' },
  { cc1_group: 'Nursing', cc2_name: 'ADON' },
  { cc1_group: 'Nursing', cc2_name: 'MDS' },
  { cc1_group: 'Nursing', cc2_name: 'Wound Nurse' },
  { cc1_group: 'Nursing', cc2_name: 'Corporate Nurse' },
  { cc1_group: 'Nursing', cc2_name: 'Infection Control' },
  { cc1_group: 'Nursing', cc2_name: 'Staffing Coordinator CNA' },
  { cc1_group: 'Nursing', cc2_name: 'Staffing Coordinator LVN' },
  // Rehab
  { cc1_group: 'Rehab', cc2_name: 'Rehab Director' },
  { cc1_group: 'Rehab', cc2_name: 'Physical Therapist' },
  { cc1_group: 'Rehab', cc2_name: 'PTA' },
  { cc1_group: 'Rehab', cc2_name: 'Occupational Therapist' },
  { cc1_group: 'Rehab', cc2_name: 'COTA' },
  { cc1_group: 'Rehab', cc2_name: 'Speech Therapist' },
  // Dietary
  { cc1_group: 'Dietary', cc2_name: 'Food Service Director' },
  { cc1_group: 'Dietary', cc2_name: 'Cook' },
  { cc1_group: 'Dietary', cc2_name: 'Dietary Aide' },
  { cc1_group: 'Dietary', cc2_name: 'Dietary' },
  // Housekeeping/Laundry
  { cc1_group: 'Housekeeping/Laundry', cc2_name: 'Housekeeping/Laundry Director' },
  { cc1_group: 'Housekeeping/Laundry', cc2_name: 'Housekeeping' },
  { cc1_group: 'Housekeeping/Laundry', cc2_name: 'Laundry' },
  // Maintenance
  { cc1_group: 'Maintenance', cc2_name: 'Maintenance Director' },
  { cc1_group: 'Maintenance', cc2_name: 'Maintenance' },
  // Administration
  { cc1_group: 'Administration', cc2_name: 'Administrator' },
  { cc1_group: 'Administration', cc2_name: 'Assistant Administrator' },
  { cc1_group: 'Administration', cc2_name: 'Admissions' },
  { cc1_group: 'Administration', cc2_name: 'Marketing' },
  { cc1_group: 'Administration', cc2_name: 'Business Office Manager' },
  { cc1_group: 'Administration', cc2_name: 'Business Office' },
  { cc1_group: 'Administration', cc2_name: 'Purchasing' },
  { cc1_group: 'Administration', cc2_name: 'Human Resources' },
  { cc1_group: 'Administration', cc2_name: 'Medical Records' },
  // Activities
  { cc1_group: 'Activities', cc2_name: 'Activity Director' },
  { cc1_group: 'Activities', cc2_name: 'Activities' },
  // Social Service
  { cc1_group: 'Social Service', cc2_name: 'Social Services' },
]

// ── Canonical nursing roles (drive the PPD line structure) ──────────────
export const NURSING_LICENSED = ['RN', 'LVN']
export const NURSING_MEDAIDE  = ['CMT']
export const NURSING_AIDE     = ['CNA']
// Any Nursing-group tag that is not licensed/med-aide/aide is treated as nursing admin.
export const NURSING_CORE = [...NURSING_LICENSED, ...NURSING_MEDAIDE, ...NURSING_AIDE]

// Preferred display order for broken-out nursing admin rows (DON before ADON).
// Unlisted admin tags fall to the end, alphabetically.
export const NURSING_ADMIN_ORDER = [
  'DON', 'ADON', 'MDS', 'Wound Nurse', 'Corporate Nurse',
  'Staffing Coordinator CNA', 'Staffing Coordinator LVN', 'Infection Control',
]

// Display label overrides: canonical tag → label shown on the report.
export const DISPLAY_LABEL: Record<string, string> = {
  CMT: 'CMA',
}

// Default absorb targets applied at report time when a dept has no explicit
// absorb_into. Covers true synonyms so they fold in even before an admin acts.
export const DEFAULT_ABSORB: Record<string, string> = {
  CMA: 'CMT',
  QMA: 'CMT',
}

// ShiftKey specialty → canonical nursing tag.
export const SHIFTKEY_SPECIALTY_MAP: Record<string, string> = {
  'RN': 'RN',
  'LVN': 'LVN',
  'LVN/LPN': 'LVN',
  'LPN': 'LVN',
  'CNA': 'CNA',
  'CMT': 'CMT',
  'CMA': 'CMT',
  'QMA': 'CMT',
  'CMA/CMT/QMA': 'CMT',
}

// Fallback category lookup for a tag not present in the facility config.
const GROUP_BY_NAME: Record<string, string> = Object.fromEntries(
  ALL_DEPARTMENTS.map(d => [d.cc2_name, d.cc1_group])
)
export function getGroup(cc2_name: string): string | null {
  return GROUP_BY_NAME[cc2_name] ?? null
}

export function displayLabel(cc2_name: string): string {
  return DISPLAY_LABEL[cc2_name] ?? cc2_name
}

// ── Facility config resolver ────────────────────────────────────────────
// Turns a facility's department rows into attribution rules used at report time.
// Tags absent from the config are treated as included, in their default category,
// with the default absorb target — so newly-seen Empeon tags are never silently
// dropped. Tags explicitly marked included=false are excluded entirely.
export interface DeptRule {
  cc1_group: string
  included: boolean
  absorb_into: string | null
}
export interface DeptResolver {
  rule: (cc2_name: string) => DeptRule
  // Final canonical tag a source tag's hours land on (follows absorb, then default).
  target: (cc2_name: string) => string
  // Whether this tag contributes any hours at all.
  active: (cc2_name: string) => boolean
}

export function buildResolver(
  depts: { cc1_group: string; cc2_name: string; included: boolean; absorb_into: string | null }[]
): DeptResolver {
  const byName = new Map(depts.map(d => [d.cc2_name, d]))

  const rule = (cc2_name: string): DeptRule => {
    const row = byName.get(cc2_name)
    if (row) {
      return {
        cc1_group: row.cc1_group,
        included: row.included,
        absorb_into: row.absorb_into ?? DEFAULT_ABSORB[cc2_name] ?? null,
      }
    }
    // Unknown tag: default to included, best-guess category, default absorb.
    return {
      cc1_group: getGroup(cc2_name) ?? 'Administration',
      included: true,
      absorb_into: DEFAULT_ABSORB[cc2_name] ?? null,
    }
  }

  const active = (cc2_name: string) => rule(cc2_name).included

  // Resolve absorb chains (A→B→C) with a cycle guard.
  const target = (cc2_name: string): string => {
    let cur = cc2_name
    const seen = new Set<string>()
    while (true) {
      if (seen.has(cur)) return cur
      seen.add(cur)
      const r = rule(cur)
      if (!r.absorb_into || r.absorb_into === cur) return cur
      cur = r.absorb_into
    }
  }

  return { rule, target, active }
}

// Order a set of nursing-admin tag names by NURSING_ADMIN_ORDER, then alphabetically.
export function orderAdminTags(tags: string[]): string[] {
  return [...tags].sort((a, b) => {
    const ia = NURSING_ADMIN_ORDER.indexOf(a)
    const ib = NURSING_ADMIN_ORDER.indexOf(b)
    if (ia !== -1 && ib !== -1) return ia - ib
    if (ia !== -1) return -1
    if (ib !== -1) return 1
    return a.localeCompare(b)
  })
}
