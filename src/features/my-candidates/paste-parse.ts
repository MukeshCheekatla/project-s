import { parseConsultantDraft, type ParsedConsultantDraft } from "@/features/ingest/domain"
import { normalizeEmail, normalizeLinkedinUrl, normalizePhone } from "@/features/provenance/identity"

/**
 * The shared ingest parser recognises a fixed dictionary of technologies only.
 * Pasted resumes and hotlists nearly always carry a labelled "Skills: ..."
 * line, which routinely contains tools outside that dictionary (Django,
 * Selenium, Playwright...). Recover those labels from the raw text; every
 * other field stays exactly as the ingest parser resolved it.
 */
const SKILLS_LABEL = /skills?\s*[:\u2013-]\s*(.+)$/i

/**
 * Consultant LinkedIn profile candidate in pasted text: optional scheme,
 * bare host or any linkedin.com subdomain (www./m./country), then /in/<slug>.
 * Company/jobs pages never match because /in/ is required.
 */
const LINKEDIN_CANDIDATE =
  /(?<![a-zA-Z0-9-])(?:https?:\/\/)?(?:[a-zA-Z0-9-]+\.)*linkedin\.com\/in\/[^\s"'<>()[\]{},;|]+/gi

/**
 * Email-shaped token in pasted text. Anything matching is email-shaped by
 * construction, so false positives are limited to addresses that are real
 * addresses (just possibly not the consultant's).
 */
const EMAIL_CANDIDATE = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g

/**
 * Conservative phone candidate: a 3-3-4 grouping that requires a separator
 * (space/dot/dash or parenthesised area code), optionally +-prefixed. Bare
 * digit runs (rates, years, zips, ids) never match, and neither do partial
 * groups (dates, SSNs). Non-US groupings (e.g. +91 99537 85507) are missed
 * on purpose rather than risk grabbing numbers that are not phones.
 */
const PHONE_CANDIDATE =
  /(?<![\d])(?:\+\d{1,3}[\s.-]?)?(?:\(\d{3}\)[\s.-]?|\d{3}[\s.-])\d{3}[\s.-]\d{4}(?!\d)/g

/** Pasted-consultant draft: ingest fields plus first LinkedIn/email/phone found ('' when none). */
export type PastedConsultantDraft = ParsedConsultantDraft & {
  linkedinUrl: string
  email: string
  phone: string
}

function skillKey(skill: string): string {
  return skill
    .trim()
    .replace(/^[-*•]\s+/, "")
    .replace(/[.,;:]+$/, "")
    .trim()
    .toLowerCase()
}

function labelledSkills(text: string): string[] {
  const skills: string[] = []
  const seen = new Set<string>()
  for (const rawLine of text.replace(/\r/g, "").split("\n")) {
    const line = rawLine.replace(/\s+/g, " ").trim()
    const value = SKILLS_LABEL.exec(line)?.[1]
    if (!value) continue
    for (const part of value.split(/[,;•|]/)) {
      const skill = skillKey(part)
      if (skill && skill.length <= 40 && !seen.has(skill)) {
        seen.add(skill)
        skills.push(skill)
      }
    }
  }
  return skills
}

/** First candidate that canonicalizes to a consultant /in/ URL wins; '' when none does. */
function firstLinkedinUrl(text: string): string {
  for (const candidate of text.match(LINKEDIN_CANDIDATE) ?? []) {
    const canonical = normalizeLinkedinUrl(candidate.replace(/[.,;:!?\]}]+$/, ""))
    if (canonical) return canonical
  }
  return ""
}

/** First email-shaped token, normalized (trim/lowercase); '' when none. */
function firstEmail(text: string): string {
  const candidate = text.match(EMAIL_CANDIDATE)?.[0]
  return candidate ? normalizeEmail(candidate) : ""
}

/** First conservative phone candidate, digits-normalized (last 10); '' when none. */
function firstPhone(text: string): string {
  const candidate = text.match(PHONE_CANDIDATE)?.[0]
  return candidate ? normalizePhone(candidate) : ""
}

/**
 * Scoring-ready shape for one pasted resume, structurally a discovery
 * ConsultantProfile (id/fullName/title/skills/location/workMode/
 * workAuthorization/experienceYears/rateUsd) minus the tenancy. workMode
 * stays null: the paste parser does not guess one, and the scorer treats
 * null as "no preference stated".
 */
export type ResumeSearchProfile = {
  id: string
  fullName: string
  title: string
  skills: string[]
  location: string | null
  workMode: null
  workAuthorization: string | null
  experienceYears: number | null
  rateUsd: number | null
  availability: string
}

/**
 * Parse resume text into the profile the matcher scores. The fallback name
 * only keeps nameless resumes (starting at a "Summary" heading) parseable;
 * it is never shown — search results are requirements, not people.
 */
export function consultantProfileFromResumeText(text: string): ResumeSearchProfile {
  const draft = parsePastedConsultant(text, { fullName: "Pasted resume" })
  return {
    id: "resume",
    fullName: draft.fullName,
    title: draft.title,
    skills: draft.skills,
    location: draft.location,
    workMode: null,
    workAuthorization: draft.workAuthorization,
    experienceYears: draft.experienceYears,
    rateUsd: draft.rateUsd,
    availability: draft.availability,
  }
}

/** Pure paste parser: ingest fields plus labelled skills the dictionary misses. */
export function parsePastedConsultant(
  text: string,
  fallback: { fullName?: string; title?: string } = {},
): PastedConsultantDraft {
  const draft = parseConsultantDraft(text, fallback)
  const seen = new Set(draft.skills.map(skillKey))
  const extra = labelledSkills(text).filter((skill) => !seen.has(skillKey(skill)))
  const withSkills = extra.length ? { ...draft, skills: [...draft.skills, ...extra] } : draft
  return {
    ...withSkills,
    linkedinUrl: firstLinkedinUrl(text),
    email: firstEmail(text),
    phone: firstPhone(text),
  }
}
