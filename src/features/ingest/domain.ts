/**
 * People paste raw JDs and resumes into chat. These parsers turn that text into
 * the structured fields the schema and the scorer already use. They are pure,
 * deterministic and deliberately conservative: an unknown value stays null
 * instead of being guessed. The raw text is always kept as the description or
 * resume, so nothing is lost when a field is not recognised.
 */

const SKILLS = [
  'Java', 'Python', 'JavaScript', 'TypeScript', 'React', 'Angular', 'Vue', 'Node.js',
  'Next.js', 'Spring Boot', 'Spring', '.NET', 'C#', 'Go', 'Rust', 'PHP', 'Ruby',
  'AWS', 'Azure', 'GCP', 'Docker', 'Kubernetes', 'Terraform', 'DevOps', 'CI/CD',
  'SQL', 'PostgreSQL', 'MySQL', 'Oracle', 'MongoDB', 'Redis', 'Kafka', 'Spark',
  'Hadoop', 'Snowflake', 'Databricks', 'Airflow', 'Machine Learning', 'AI',
  'Salesforce', 'SAP', 'Workday', 'ServiceNow', 'Epic', 'HL7', 'FHIR',
  'HTML', 'CSS', 'GraphQL', 'REST', 'Microservices', 'Linux', 'Git',
] as const

const VISA_PATTERNS: Array<[RegExp, string]> = [
  [/\b(no\s+sponsorship|sponsorship\s+not\s+available|must\s+be\s+authorized)\b/i, 'No sponsorship'],
  [/\b(us\s*citizen|citizen|usc)\b/i, 'USC'],
  [/\b(green\s*card|gc)\b/i, 'GC'],
  [/\b(gc\s*ead|ead)\b/i, 'GC EAD'],
  [/\b(h1b|h-1b)\b/i, 'H1B'],
  [/\b(h4\s*ead|h-4\s*ead)\b/i, 'H4 EAD'],
  [/\b(tn\s*visa|tn)\b/i, 'TN'],
  [/\b(opt|cpt)\b/i, 'OPT/CPT'],
]

const TITLE_WORDS = [
  'engineer', 'developer', 'architect', 'analyst', 'consultant', 'manager',
  'administrator', 'specialist', 'scientist', 'lead', 'designer', 'programmer',
]

function lines(text: string): string[] {
  return text
    .replace(/\r/g, '')
    .split('\n')
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
}

function afterLabel(line: string, labels: readonly string[]): string | null {
  for (const label of labels) {
    const match = new RegExp('^' + label + '\\s*[:–-]\\s*(.+)$', 'i').exec(line)
    if (match?.[1]) return match[1].trim()
  }
  return null
}

function findSkills(text: string): string[] {
  const found = new Set<string>()
  // Labelled skills ("Skills: X, Y, Z") anywhere on a line — simple split, no dictionary needed.
  for (const line of lines(text)) {
    const inline = /skills?\s*[:\u2013-]\s*(.+)$/i.exec(line)?.[1]
    const labelled = inline?.trim() || afterLabel(line, ['skills', 'technical skills', 'core skills', 'skill set'])
    if (labelled) {
      for (const part of labelled.split(/[,;•|]/)) {
        const skill = part.trim().replace(/^[-*•]\s+/, '')
        if (skill && skill.length <= 40) found.add(skill)
      }
    }
  }
  for (const skill of SKILLS) {
    const escaped = skill.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    if (new RegExp('(^|[^a-z0-9])' + escaped + '([^a-z0-9]|$)', 'i').test(text)) {
      found.add(skill)
    }
  }
  return [...found]
}

function findVisa(text: string): string | null {
  for (const [pattern, label] of VISA_PATTERNS) {
    if (pattern.test(text)) return label
  }
  return null
}

function findLocation(text: string): string | null {
  for (const line of lines(text)) {
    const labelled = afterLabel(line, ['location', 'loc', 'city', 'work location'])
    if (labelled) return labelled.replace(/\s*\(.*\)\s*$/, '').slice(0, 200)
  }
  const cityState = /\b([A-Z][a-zA-Z .'-]{1,40},\s*(?:[A-Z]{2}|[A-Z][a-z]+))\b/.exec(text)
  return cityState?.[1]?.trim() ?? null
}

function findRate(text: string): number | null {
  const patterns = [
    /(?:rate|pay|bill)\s*[:–-]?\s*\$?\s*(\d{2,3}(?:\.\d+)?)\s*(?:\/|per\s*)?\s*(?:hr|hour)/i,
    /\$\s*(\d{2,3}(?:\.\d+)?)\s*(?:\/|per\s*)?\s*(?:hr|hour)/i,
    /(?:rate|pay|bill)\s*[:–-]?\s*\$?\s*(\d{2,3}(?:\.\d+)?)/i,
  ]
  for (const pattern of patterns) {
    const match = pattern.exec(text)
    if (match?.[1]) {
      const value = Number(match[1])
      if (value > 0 && value <= 1000) return value
    }
  }
  return null
}

function findExperience(text: string): { min: number | null; max: number | null; years: number | null } {
  const range = /(\d{1,2})\s*(?:-|to|–)\s*(\d{1,2})\s*\+?\s*(?:years|yrs)/i.exec(text)
  if (range) {
    return { min: Number(range[1]), max: Number(range[2]), years: Number(range[1]) }
  }
  const plus = /(\d{1,2})\s*\+\s*(?:years|yrs)/i.exec(text)
  if (plus) return { min: Number(plus[1]), max: null, years: Number(plus[1]) }
  const any = /(\d{1,2})\s*(?:years|yrs)/i.exec(text)
  if (any) return { min: null, max: null, years: Number(any[1]) }
  return { min: null, max: null, years: null }
}

function findWorkMode(text: string): 'onsite' | 'remote' | 'hybrid' | null {
  if (/\bhybrid\b/i.test(text)) return 'hybrid'
  if (/\bremote\b|\bwork\s+from\s+home\b|\bwfh\b/i.test(text)) return 'remote'
  if (/\bonsite\b|\bon-site\b|\bin\s+office\b/i.test(text)) return 'onsite'
  return null
}

function findEmploymentType(text: string): 'c2c' | 'w2' | 'c2h' | 'fulltime' | null {
  if (/\bc2c\b|corp\s*to\s*corp/i.test(text)) return 'c2c'
  if (/\bc2h\b|contract\s*to\s*hire/i.test(text)) return 'c2h'
  if (/\bw2\b/i.test(text)) return 'w2'
  if (/\bfull\s*time\b|\bfulltime\b|permanent/i.test(text)) return 'fulltime'
  return null
}

export type ParsedRequirementDraft = {
  title: string
  skills: string[]
  location: string | null
  workAuthorization: string | null
  rateUsd: number | null
  experienceMin: number | null
  experienceMax: number | null
  workMode: 'onsite' | 'remote' | 'hybrid' | null
  employmentType: 'c2c' | 'w2' | 'c2h' | 'fulltime' | null
  description: string
  keyRequirements: string[]
}

export function parseRequirementDraft(text: string, fallbackTitle?: string): ParsedRequirementDraft {
  const raw = text.trim()
  if (!raw) throw new Error('A job needs its raw JD text')

  const rows = lines(raw)
  const labelledTitle = rows.map((line) => afterLabel(line, ['job title', 'title', 'role', 'position'])).find(Boolean)
  // Forwarded-mail shapes: skip header blocks, greetings and quoted lines when
  // picking a title, and strip Re:/Fwd: stacks from the subject fallback.
  const subjectTitle = fallbackTitle
    ? fallbackTitle.trim().replace(/^(?:(?:re|fwd?)\s*:\s*)+/i, '').trim() || undefined
    : undefined
  const firstTitleLine =
    rows.find(
      (line) =>
        line.length <= 120 &&
        !/^(requirements?|skills?|location|rate|from|sent|to|cc|bcc|date|subject)\s*:/i.test(line) &&
        !line.startsWith('>') &&
        !/^(hi|hello|hey|dear|good\s+(morning|afternoon|evening))\b[^.!?]{0,60}[,!]?$/i.test(line),
    ) ?? null
  const title = labelledTitle ?? firstTitleLine ?? subjectTitle ?? 'Untitled job'

  const experience = findExperience(raw)
  const keyRequirements = rows
    .filter((line) => /^[-*•]\s+/.test(line))
    .map((line) => line.replace(/^[-*•]\s+/, '').slice(0, 300))
    .slice(0, 20)

  return {
    title: title.slice(0, 200),
    skills: findSkills(raw),
    location: findLocation(raw),
    workAuthorization: findVisa(raw),
    rateUsd: findRate(raw),
    experienceMin: experience.min,
    experienceMax: experience.max,
    workMode: findWorkMode(raw),
    employmentType: findEmploymentType(raw),
    description: raw.slice(0, 20_000),
    keyRequirements,
  }
}

export type ParsedConsultantDraft = {
  fullName: string
  title: string
  skills: string[]
  location: string | null
  workAuthorization: string | null
  experienceYears: number | null
  rateUsd: number | null
  availability: 'available' | 'on_project' | 'on_hold' | 'unavailable'
  resumeText: string
}

export function parseConsultantDraft(
  text: string,
  fallback: { fullName?: string; title?: string } = {},
): ParsedConsultantDraft {
  const raw = text.trim()
  if (!raw) throw new Error('A consultant needs resume text')

  const rows = lines(raw)
  const first = rows[0] ?? ''
  const isHeading = /\b(summary|resume|profile|experience|skills|education|objective|certifications?)\b/i.test(first)
  const looksLikeName =
    first.length <= 80 &&
    !isHeading &&
    !/@|https?:|www\.|\d{3}[-.\s]\d{3}/.test(first) &&
    first.split(' ').length <= 5
  const labelledName = rows.map((line) => afterLabel(line, ['name', 'candidate', 'consultant'])).find(Boolean)
  const fullName = (labelledName ?? (looksLikeName ? first : fallback.fullName) ?? '').trim()
  if (!fullName) throw new Error('Could not find a consultant name; pass fullName explicitly')

  const labelledTitle = rows
    .map((line) => afterLabel(line, ['title', 'current title', 'designation', 'role']))
    .find(Boolean)
  const title =
    labelledTitle ??
    fallback.title?.trim() ??
    rows.find(
      (line) =>
        line !== first &&
        line.length <= 100 &&
        TITLE_WORDS.some((word) => line.toLowerCase().includes(word)),
    ) ??
    'Consultant'

  const experience = findExperience(raw)
  const availability = /\b(on\s+project|currently\s+working|not\s+available)\b/i.test(raw)
    ? 'on_project'
    : /\b(on\s+hold|hold)\b/i.test(raw)
      ? 'on_hold'
      : /\b(unavailable|do\s+not\s+contact|not\s+looking)\b/i.test(raw)
        ? 'unavailable'
        : 'available'

  return {
    fullName: fullName.slice(0, 200),
    title: title.slice(0, 200),
    skills: findSkills(raw),
    location: findLocation(raw),
    workAuthorization: findVisa(raw),
    experienceYears: experience.years,
    rateUsd: findRate(raw),
    availability,
    resumeText: raw.slice(0, 200_000),
  }
}
