/** Pure interface for the seeker (individual account) module: types and client-safe helpers. */

export type ProfileKind = "claimed" | "individual"

/** The signed-in individual's own profile, whether claimed from a recruiter or self-created. */
export type MyProfile = {
  kind: ProfileKind
  fullName: string
  title: string
  skills: string[]
  location: string | null
  workAuthorization: string | null
  experienceYears: number | null
  rateUsd: number | null
  availability: string
  workMode: string | null
  email: string | null
  phone: string | null
  linkedinUrl: string | null
  updatedAt: string
}

export type MyApplication = {
  id: string
  requirementId: string
  title: string
  slug: string | null
  status: string
  note: string | null
  appliedAt: string
}

export type JobApplyState = {
  accountKind: "employer" | "individual" | null
  applied: boolean
  appliedCount: number
}

export type JobApplicant = {
  id: string
  applicantName: string
  applicantEmail: string
  requirementId: string
  jobTitle: string
  jobSlug: string | null
  note: string | null
  appliedAt: string
}

/** Comma-separated skills input to a clean, de-duplicated list (max 30 items, 60 chars each). */
export function parseSkillsCsv(value: string): string[] {
  const seen = new Set<string>()
  const skills: string[] = []
  for (const raw of value.split(",")) {
    const skill = raw.trim().slice(0, 60)
    if (!skill) continue
    const key = skill.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    skills.push(skill)
    if (skills.length >= 30) break
  }
  return skills
}
