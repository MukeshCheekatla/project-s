import { canonicalState, type WorkMode } from './values'

export type { WorkMode } from './values'

/**
 * Explainable matching between requirements and bench consultants. All rules are
 * pure so they can be reused by search, recommendations, alerts and reports and
 * unit-tested without a database. Scores are 0-100 with human-readable reasons.
 */

export type JobProfile = {
  id: string
  title: string
  skills: string[]
  location: string | null
  workMode: WorkMode | null
  workAuthorization: string | null
  experienceYears: number | null
  rateUsd: number | null
  description?: string | null
  clientName?: string | null
  employmentType?: 'c2c' | 'w2' | 'c2h' | 'fulltime'
  createdAt?: Date | null
}

export type ConsultantProfile = {
  id: string
  fullName: string
  title: string
  skills: string[]
  location: string | null
  workMode: WorkMode | null
  workAuthorization: string | null
  experienceYears: number | null
  rateUsd: number | null
  availability?: string | null
  updatedAt?: Date | null
}

export type MatchScore = {
  score: number
  reasons: string[]
  gaps: string[]
}

export type CandidateMatch = MatchScore & { candidate: ConsultantProfile }
export type JobMatch = MatchScore & { job: JobProfile }
export type DuplicateGroup = { representative: JobProfile; matches: JobProfile[]; score: number }

export function normalizeTokens(value: string | null | undefined): string[] {
  return (value ?? '')
    .toLowerCase()
    .split(/[^a-z0-9+#.]+/)
    .filter((token) => token.length > 0)
}

function skillSet(skills: readonly string[]): Set<string> {
  const set = new Set<string>()
  for (const skill of skills) for (const token of normalizeTokens(skill)) set.add(token)
  return set
}

function coversSkill(required: string, available: Set<string>): boolean {
  const tokens = normalizeTokens(required)
  return tokens.length > 0 && tokens.every((token) => available.has(token))
}

/** Canonical visa tokens: Jobshorn-style labels ("US Citizens", "Green Card")
 * and stored short codes ("USC", "GC") must compare equal. */
function canonicalVisaTokens(value: string | null | undefined): string[] {
  const raw = (value ?? '').toLowerCase()
  const tokens = normalizeTokens(value)
  const out = new Set<string>()
  for (const t of tokens) {
    if (t === 'usc' || t === 'citizen' || t === 'citizens' || t === 'us') out.add('citizen')
    else if (t === 'green' || t === 'card') out.add('gc')
    else out.add(t)
  }
  if (/green\s*card/.test(raw)) out.add('gc')
  if (/citizen/.test(raw)) out.add('citizen')
  return [...out]
}

/** Visa strings can list multiple values ("H1B, GC") or use aliases ("H1B (T)"). */
export function visaMatches(required: string | null | undefined, held: string | null | undefined): boolean {
  const requiredTokens = canonicalVisaTokens(required)
  const heldTokens = canonicalVisaTokens(held)
  if (requiredTokens.length === 0 || requiredTokens.some((t) => t === 'all' || t === 'any')) return true
  if (heldTokens.length === 0 || heldTokens.some((t) => t === 'all' || t === 'any')) return false
  return requiredTokens.some((requiredToken) =>
    heldTokens.some(
      (heldToken) =>
        heldToken === requiredToken ||
        (heldToken.length > 1 && requiredToken.length > 1 && heldToken.includes(requiredToken)),
    ),
  )
}

/** City/state compatibility: shared location tokens, or either side is remote. */
export function locationCompatible(a: string | null | undefined, b: string | null | undefined): boolean {
  const left = normalizeTokens(a)
  const right = normalizeTokens(b)
  if (left.some((t) => t === 'remote') || right.some((t) => t === 'remote')) return true
  if (left.length === 0 || right.length === 0) return false
  const leftStates = left.map(canonicalState).filter(Boolean)
  const rightStates = right.map(canonicalState).filter(Boolean)
  if (left.some((token) => token.length > 2 && right.includes(token))) return true

  const leftHasCity = left.some((token) => token.length > 2 && !leftStates.includes(token))
  const rightHasCity = right.some((token) => token.length > 2 && !rightStates.includes(token))
  const sharedState = leftStates.some((token) => rightStates.includes(token))
  return sharedState && (!leftHasCity || !rightHasCity)
}

export function workModeCompatible(job: WorkMode | null, consultant: WorkMode | null): boolean {
  if (!job || !consultant) return true
  if (job === 'remote') return consultant === 'remote' || consultant === 'hybrid'
  if (job === 'hybrid') return true
  return consultant === 'onsite' || consultant === 'hybrid'
}

/** Score one consultant against one requirement. */
export function scoreCandidateForJob(job: JobProfile, consultant: ConsultantProfile): MatchScore {
  const reasons: string[] = []
  const gaps: string[] = []
  let score = 0

  const available = skillSet(consultant.skills)
  if (job.skills.length === 0) {
    score += 40
  } else {
    const matched = job.skills.filter((skill) => coversSkill(skill, available))
    score += Math.round((matched.length / job.skills.length) * 40)
    if (matched.length > 0) reasons.push('Skills: ' + matched.join(', '))
    const missing = job.skills.filter((skill) => !coversSkill(skill, available))
    if (missing.length > 0) gaps.push('Missing skills: ' + missing.join(', '))
  }

  if (job.experienceYears == null) {
    score += 20
  } else if (consultant.experienceYears == null) {
    gaps.push('Experience not stated on the bench')
  } else if (consultant.experienceYears >= job.experienceYears) {
    score += 20
    reasons.push('Experience: ' + consultant.experienceYears + ' yrs')
  } else {
    score += Math.round((consultant.experienceYears / job.experienceYears) * 20)
    gaps.push('Experience below the required ' + job.experienceYears + ' yrs')
  }

  if (visaMatches(job.workAuthorization, consultant.workAuthorization)) {
    score += 15
    reasons.push('Work authorization compatible')
  } else {
    gaps.push('Visa mismatch: ' + String(consultant.workAuthorization ?? 'not stated'))
  }

  if (!job.location || locationCompatible(job.location, consultant.location)) {
    score += 15
    reasons.push('Location compatible')
  } else if (workModeCompatible(job.workMode, consultant.workMode)) {
    score += 10
    reasons.push('Work preference compatible')
  } else {
    gaps.push('Location or work preference mismatch')
  }

  if (job.rateUsd == null || consultant.rateUsd == null) {
    score += 5
  } else if (consultant.rateUsd <= job.rateUsd) {
    score += 10
    reasons.push('Rate within budget')
  } else {
    score += 4
    gaps.push('Rate above the job budget')
  }

  return { score, reasons, gaps }
}

/** Ranked consultant recommendations for a requirement. */
export function rankCandidates(
  job: JobProfile,
  candidates: readonly ConsultantProfile[],
  limit = 20,
  minScore = 1,
): CandidateMatch[] {
  return candidates
    .map((candidate) => ({ candidate, ...scoreCandidateForJob(job, consultantProfileFor(candidate)) }))
    .filter((match) => match.score >= minScore)
    .sort((a, b) => b.score - a.score || a.candidate.fullName.localeCompare(b.candidate.fullName))
    .slice(0, limit)
}

function consultantProfileFor(consultant: ConsultantProfile): ConsultantProfile {
  return consultant
}

/** Similarity of two requirements, 0-100: title 40, skills 40, location 10, terms 10. */
export function jobSimilarity(a: JobProfile, b: JobProfile): number {
  const titleA = new Set(normalizeTokens(a.title))
  const titleB = new Set(normalizeTokens(b.title))
  const union = new Set([...titleA, ...titleB])
  const titleOverlap = union.size === 0 ? 0 : [...titleA].filter((t) => titleB.has(t)).length / union.size

  const skillsA = skillSet(a.skills)
  const skillsB = skillSet(b.skills)
  if (skillsA.size === 0 && skillsB.size === 0) return Math.round(titleOverlap * 40 + 40 + 10 + 10)
  const skillUnion = new Set([...skillsA, ...skillsB])
  const skillOverlap = skillUnion.size === 0 ? 0 : [...skillsA].filter((t) => skillsB.has(t)).length / skillUnion.size

  const place = locationCompatible(a.location, b.location) ? 10 : 0
  const terms =
    (visaMatches(a.workAuthorization, b.workAuthorization) ? 5 : 0) +
    (workModeCompatible(a.workMode, b.workMode) ? 5 : 0)
  return Math.round(titleOverlap * 40 + skillOverlap * 40 + place + terms)
}

export function findSimilarJobs(
  job: JobProfile,
  jobs: readonly JobProfile[],
  limit = 5,
): JobMatch[] {
  return jobs
    .filter((candidate) => candidate.id !== job.id)
    .map((candidate) => ({ job: candidate, score: jobSimilarity(job, candidate), reasons: [], gaps: [] }))
    .filter((match) => match.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
}

/** Group near-identical requirements (same role, same place) posted more than once. */
export function findDuplicateJobs(
  jobs: readonly JobProfile[],
  threshold = 85,
): DuplicateGroup[] {
  const groups: DuplicateGroup[] = []
  for (const job of jobs) {
    const group = groups.find(
      (candidate) =>
        jobSimilarity(candidate.representative, job) >= threshold &&
        (!job.location || !candidate.representative.location || locationCompatible(job.location, candidate.representative.location)),
    )
    if (group) {
      group.matches.push(job)
      group.score = Math.min(group.score, jobSimilarity(group.representative, job))
    } else {
      groups.push({ representative: job, matches: [], score: 100 })
    }
  }
  return groups.filter((group) => group.matches.length > 0)
}
/**
 * Jobshorn jobs-filter parity maps (harvested 2026-12-19, see
 * competitor-profiles/jobshorn-jobs-filters-2026-12-19.md). Our requirements
 * store JD text plus a small structured core (workMode, employmentType,
 * experienceMin/Max, rateUsd, workAuthorization); everything without a
 * structured column is matched as keywords over title+description and is
 * therefore approximate by design.
 *
 * Mapping table:
 * - Freshness -> postedCutoff days (1/3/5/7/15/30).
 * - Experience Level Jr(0-2)/Mid(3-5)/Senior(6+) -> experienceMin range
 *   (unknown years pass: unstated is not excluded). Lead/Manager/
 *   CTO/CFO/CEO/CIO -> title keyword match only.
 * - Work Type remote variants / work-from-home variants -> workMode remote;
 *   hybrid variants -> hybrid; on-site variants -> onsite. Travel Jobs and
 *   travel variants -> keyword 'travel'
 *   over title/description/location (no workMode constraint).
 * - Job Type Full Time->fulltime, Contract W2->w2, C2H W2->c2h,
 *   Contract Corp-To-Corp->c2c, C2H Corp-To-Corp->c2h (structured enum);
 *   Contract 1099/C2H 1099/Part Time/Temporary/Internship/Commission/
 *   Fraction Hire -> keyword buckets (no enum exists for them).
 * - Education -> description keywords.
 * - Compensation -> rateUsd >= threshold; yearly buckets /2080 rounded.
 * - Security Clearance -> title/description keywords (text-matched, our JD
 *   text is the only source; not a structured clearance field).
 * - Job Category -> SOC major-group presets keyword-matched over
 *   title/description. Fuzzy: a requirement has no category column, so the
 *   867 detailed SOC titles are NOT offered as filter values.
 * - Industry, Disabilities, Veteran Service: deliberately NOT implemented
 *   (no industry column on requirement/client; seeker EEO attributes have
 *   no counterpart on requirements and filtering on them is discriminatory).
 */

/** Freshness buckets incl. legacy public values (14d) kept for old links. */
export const POSTED_DAYS: Readonly<Record<string, number>> = {
  '24h': 1, '3d': 3, '5d': 5, '7d': 7, '14d': 14, '15d': 15, '30d': 30,
}
export function postedDays(posted: string | null | undefined): number | null {
  if (!posted || posted === 'any') return null
  return POSTED_DAYS[posted] ?? null
}

export type ExperienceLevel = 'entry' | 'mid' | 'senior' | 'lead' | 'manager' | 'executive'
export const EXPERIENCE_LEVELS: readonly ExperienceLevel[] = ['entry', 'mid', 'senior', 'lead', 'manager', 'executive']
/** Structured year ranges on experienceMin (years=null passes, see header). */
export const EXPERIENCE_YEAR_RANGES: Partial<Record<ExperienceLevel, { min: number; max: number | null }>> = {
  entry: { min: 0, max: 2 },
  mid: { min: 3, max: 5 },
  senior: { min: 6, max: null },
}
/** Lead/Manager/executive levels have no year range: title keywords only. */
export const ROLE_TITLE_KEYWORDS: Readonly<Record<'lead' | 'manager' | 'executive', readonly string[]>> = {
  lead: ['lead', 'principal'],
  manager: ['manager', 'director', 'head of', 'supervisor'],
  executive: ['chief', 'cto', 'ceo', 'cfo', 'cio', 'coo', 'vice president', 'vp', 'president'],
}
export function matchesExperienceLevel(
  job: { title: string; experienceYears: number | null },
  level: ExperienceLevel | null | undefined,
): boolean {
  if (!level) return true
  const range = EXPERIENCE_YEAR_RANGES[level]
  if (range) {
    if (job.experienceYears == null) return true
    return job.experienceYears >= range.min && (range.max == null || job.experienceYears <= range.max)
  }
  const title = job.title.toLowerCase()
  return ROLE_TITLE_KEYWORDS[level as keyof typeof ROLE_TITLE_KEYWORDS].some((k) => title.includes(k))
}

export type WorkTypeBucket = 'remote' | 'hybrid' | 'onsite' | 'travel'
export const WORK_TYPE_BUCKETS: readonly WorkTypeBucket[] = ['remote', 'hybrid', 'onsite', 'travel']
/** workType -> structured workMode; travel has none (keyword only). */
export const WORK_TYPE_WORK_MODE: Readonly<Partial<Record<WorkTypeBucket, WorkMode>>> = {
  remote: 'remote', hybrid: 'hybrid', onsite: 'onsite',
}
export const TRAVEL_KEYWORDS: readonly string[] = ['travel']
export function matchesWorkType(job: JobProfile, bucket: WorkTypeBucket | null | undefined): boolean {
  if (!bucket) return true
  if (bucket === 'travel') {
    const hay = (job.title + ' ' + (job.description ?? '') + ' ' + (job.location ?? '')).toLowerCase()
    return TRAVEL_KEYWORDS.some((k) => hay.includes(k))
  }
  return job.workMode == null || job.workMode === WORK_TYPE_WORK_MODE[bucket]
}

export type JobTypeBucket =
  | 'fulltime' | 'w2' | 'c2h-w2' | 'c2c' | 'c2h-c2c'
  | 'contract1099' | 'parttime' | 'temporary' | 'internship' | 'commission' | 'fraction'
export const JOB_TYPE_BUCKETS: readonly JobTypeBucket[] = [
  'fulltime', 'w2', 'c2h-w2', 'c2c', 'c2h-c2c',
  'contract1099', 'parttime', 'temporary', 'internship', 'commission', 'fraction',
]
/** Jobshorn Job Type -> structured employmentType where an enum value exists. */
export const JOB_TYPE_EMPLOYMENT_TYPE: Readonly<Partial<Record<JobTypeBucket, JobProfile['employmentType']>>> = {
  fulltime: 'fulltime', w2: 'w2', 'c2h-w2': 'c2h', c2c: 'c2c', 'c2h-c2c': 'c2h',
}
/** Keyword buckets for Job Types with no structured enum (title/description). */
export const JOB_TYPE_KEYWORDS: Readonly<Partial<Record<JobTypeBucket, readonly string[]>>> = {
  contract1099: ['1099'],
  parttime: ['part-time', 'part time'],
  temporary: ['temporary', 'temp'],
  internship: ['intern'],
  commission: ['commission'],
  fraction: ['fraction'],
}
export function matchesJobType(job: JobProfile, bucket: JobTypeBucket | null | undefined): boolean {
  if (!bucket) return true
  const structured = JOB_TYPE_EMPLOYMENT_TYPE[bucket]
  if (structured) return !job.employmentType || job.employmentType === structured
  const hay = (job.title + ' ' + (job.description ?? '')).toLowerCase()
  return (JOB_TYPE_KEYWORDS[bucket] ?? []).some((k) => hay.includes(k))
}

export type EducationBucket = 'highschool' | 'associate' | 'bachelor' | 'master' | 'doctorate'
export const EDUCATION_BUCKETS: readonly EducationBucket[] = ['highschool', 'associate', 'bachelor', 'master', 'doctorate']
export const EDUCATION_KEYWORDS: Readonly<Record<EducationBucket, readonly string[]>> = {
  highschool: ['high school'],
  associate: ['associate'],
  bachelor: ['bachelor'],
  master: ['master'],
  doctorate: ['doctorate', 'ph.d', 'phd'],
}
export function matchesEducation(description: string | null | undefined, bucket: EducationBucket | null | undefined): boolean {
  if (!bucket) return true
  const hay = (description ?? '').toLowerCase()
  return EDUCATION_KEYWORDS[bucket].some((k) => hay.includes(k))
}

export type CompensationBucket =
  | 'h15' | 'h30' | 'h45' | 'h60' | 'h80' | 'h100'
  | 'y24000' | 'y35000' | 'y60000' | 'y80000' | 'y100000' | 'y125000' | 'y150000'
/** Jobshorn Compensation labels verbatim; yearly converted at 2080 h/yr. */
export const COMPENSATION_OPTIONS: ReadonlyArray<{ value: CompensationBucket; label: string; minRate: number }> = [
  { value: 'h15', label: '$15-/+ /Hourly', minRate: 15 },
  { value: 'h30', label: '$30+/Hourly', minRate: 30 },
  { value: 'h45', label: '$45+/Hourly', minRate: 45 },
  { value: 'h60', label: '$60+/Hourly', minRate: 60 },
  { value: 'h80', label: '$80+/Hourly', minRate: 80 },
  { value: 'h100', label: '$100+/Hourly', minRate: 100 },
  { value: 'y24000', label: '$24,000-/+ /Yearly', minRate: Math.round(24000 / 2080) },
  { value: 'y35000', label: '$35,000+/Yearly', minRate: Math.round(35000 / 2080) },
  { value: 'y60000', label: '$60,000+/Yearly', minRate: Math.round(60000 / 2080) },
  { value: 'y80000', label: '$80,000+/Yearly', minRate: Math.round(80000 / 2080) },
  { value: 'y100000', label: '$100,000+/Yearly', minRate: Math.round(100000 / 2080) },
  { value: 'y125000', label: '$125,000+/Yearly', minRate: Math.round(125000 / 2080) },
  { value: 'y150000', label: '$150,000+/Yearly', minRate: Math.round(150000 / 2080) },
]
export function compensationMinRate(bucket: CompensationBucket | null | undefined): number | null {
  if (!bucket) return null
  return COMPENSATION_OPTIONS.find((o) => o.value === bucket)?.minRate ?? null
}

export type SecurityClearanceBucket =
  | 'confidential' | 'secret' | 'top-secret' | 'sensitive' | 'public-trust'
  | 'homeland-security' | 'dept-of-energy' | 'ts-sci' | 'ts-sci-polygraph'
  | 'intelligence' | 'q-clearance' | 'l-clearance' | 'yankee-white' | 'sap'
export const SECURITY_CLEARANCE_BUCKETS: readonly SecurityClearanceBucket[] = [
  'confidential', 'secret', 'top-secret', 'sensitive', 'public-trust',
  'homeland-security', 'dept-of-energy', 'ts-sci', 'ts-sci-polygraph',
  'intelligence', 'q-clearance', 'l-clearance', 'yankee-white', 'sap',
]
/** Text-matched over title+description: JDs are the only clearance source we store. */
export const SECURITY_CLEARANCE_KEYWORDS: Readonly<Record<SecurityClearanceBucket, readonly string[]>> = {
  confidential: ['confidential'],
  secret: ['secret'],
  'top-secret': ['top secret', 'top-secret'],
  sensitive: ['sensitive'],
  'public-trust': ['public trust'],
  'homeland-security': ['homeland security', 'dhs'],
  'dept-of-energy': ['dept of energy', 'department of energy', 'doe'],
  'ts-sci': ['ts/sci', 'ts-sci', 'top secret/sci', 'sensitive compartmented'],
  'ts-sci-polygraph': ['polygraph'],
  intelligence: ['intelligence', 'nsa', 'cia'],
  'q-clearance': ['q clearance'],
  'l-clearance': ['l clearance'],
  'yankee-white': ['yankee white'],
  sap: ['special access program', 'sap'],
}
export function matchesSecurityClearance(text: string | null | undefined, bucket: SecurityClearanceBucket | null | undefined): boolean {
  if (!bucket) return true
  const hay = (text ?? '').toLowerCase()
  return SECURITY_CLEARANCE_KEYWORDS[bucket].some((k) => hay.includes(k))
}

/** SOC major groups (23) as keyword presets over title/description. Fuzzy by
 * necessity — no category column exists; head-noun keywords only. */
export const JOB_CATEGORY_MAJOR_GROUPS = [
  'Management', 'Business and Financial Operations', 'Computer and Mathematical',
  'Architecture and Engineering', 'Life, Physical, and Social Science',
  'Community and Social Service', 'Legal', 'Education, Training, and Library',
  'Arts, Design, Entertainment, Sports, and Media', 'Healthcare Practitioners and Technical',
  'Healthcare Support', 'Protective Service', 'Food Preparation and Serving',
  'Building and Grounds Cleaning and Maintenance', 'Personal Care and Service',
  'Sales and Related', 'Office and Administrative Support', 'Farming, Fishing, and Forestry',
  'Construction and Extraction', 'Installation, Maintenance, and Repair',
  'Production', 'Transportation and Material Moving', 'Military Specific',
] as const
export type JobCategoryMajorGroup = (typeof JOB_CATEGORY_MAJOR_GROUPS)[number]
export const JOB_CATEGORY_KEYWORDS: Readonly<Record<JobCategoryMajorGroup, readonly string[]>> = {
  'Management': ['manager', 'director', 'chief', 'executive', 'administrator'],
  'Business and Financial Operations': ['accountant', 'auditor', 'analyst', 'financial', 'budget', 'claims adjuster', 'compliance'],
  'Computer and Mathematical': ['software', 'developer', 'engineer', 'data', 'programmer', 'systems', 'quality assurance', 'support specialist'],
  'Architecture and Engineering': ['architect', 'civil engineer', 'mechanical engineer', 'electrical engineer', 'industrial engineer'],
  'Life, Physical, and Social Science': ['scientist', 'research', 'laboratory', 'chemist', 'biologist', 'psychologist', 'economist'],
  'Community and Social Service': ['social worker', 'counselor', 'community', 'rehabilitation'],
  'Legal': ['attorney', 'lawyer', 'judge', 'paralegal', 'legal'],
  'Education, Training, and Library': ['teacher', 'instructor', 'professor', 'tutor', 'librarian', 'education'],
  'Arts, Design, Entertainment, Sports, and Media': ['designer', 'artist', 'writer', 'editor', 'photographer', 'media', 'broadcast'],
  'Healthcare Practitioners and Technical': ['nurse', 'physician', 'therapist', 'pharmacist', 'dental', 'medical', 'healthcare', 'clinical'],
  'Healthcare Support': ['home health aide', 'nursing assistant', 'phlebotomist', 'medical assistant'],
  'Protective Service': ['police', 'firefighter', 'security guard', 'correctional', 'detective'],
  'Food Preparation and Serving': ['cook', 'chef', 'waiter', 'bartender', 'food preparation'],
  'Building and Grounds Cleaning and Maintenance': ['janitor', 'cleaner', 'landscaping', 'groundskeeper', 'building cleaning'],
  'Personal Care and Service': ['childcare', 'hairstylist', 'massage', 'personal care', 'fitness trainer'],
  'Sales and Related': ['sales', 'retail', 'cashier', 'real estate broker', 'sales representative'],
  'Office and Administrative Support': ['clerk', 'secretary', 'receptionist', 'administrative assistant', 'office clerk', 'data entry'],
  'Farming, Fishing, and Forestry': ['farmer', 'rancher', 'fisher', 'forestry', 'logging'],
  'Construction and Extraction': ['construction', 'carpenter', 'electrician', 'plumber', 'extraction', 'roofing'],
  'Installation, Maintenance, and Repair': ['mechanic', 'repair', 'maintenance technician', 'installer', 'technician'],
  'Production': ['production', 'assembler', 'machinist', 'welder', 'operator'],
  'Transportation and Material Moving': ['driver', 'truck', 'material moving', 'delivery', 'pilot'],
  'Military Specific': ['military', 'infantry', 'soldier', 'air crew'],
}

/** Jobshorn Work Authorization labels in UI order. */
export const WORK_AUTHORIZATION_LABELS: readonly string[] = [
  'US Citizens', 'Green Card', 'TN', 'Will Sponsor H1B', 'H1B', 'STEM/OPT EAD',
  'CPT', 'GC EAD', 'L2 EAD', 'E3', 'J1/J2', 'H4 EAD', 'O', 'R',
]
/** Search terms for a visa label/free text against the short workAuthorization
 * field (substring semantics, OR). Canonical labels map to stored aliases;
 * unknown free text passes through unchanged (legacy behavior). */
const VISA_SEARCH_TERMS: Readonly<Record<string, readonly string[]>> = {
  'us citizens': ['citizen', 'usc', 'u.s. citizen', 'us citizen'],
  'green card': ['green card', 'gc'],
  'tn': ['tn'],
  'will sponsor h1b': ['h1b', 'will sponsor', 'sponsor'],
  'h1b': ['h1b'],
  'stem/opt ead': ['stem', 'opt', 'ead'],
  'cpt': ['cpt'],
  'gc ead': ['gc ead', 'green card', 'gc'],
  'l2 ead': ['l2', 'ead'],
  'e3': ['e3'],
  'j1/j2': ['j1', 'j2'],
  'h4 ead': ['h4', 'ead'],
  'o': ['o-1', 'o1', ' o '],
  'r': ['r-1', 'r1'],
}
export function visaSearchTerms(visa: string | null | undefined): string[] {
  const raw = (visa ?? '').trim()
  if (!raw) return []
  const known = VISA_SEARCH_TERMS[raw.toLowerCase()]
  if (known) return [...known]
  return [raw]
}

