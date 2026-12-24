import { splitFullName } from "@/features/candidates"

/**
 * Mapping from a parsed pasted resume (parsePastedResumeFn) into the Add
 * Candidate form state. Pure presentation glue only: the parser decides
 * what a resume says, this decides how a found value lands in a form field.
 *
 * Merge rule: a value the parser actually found wins; a missing value
 * (null, blank, or an empty skills list) leaves the current entry alone —
 * so a fresh form stays blank (never the string "undefined") and text the
 * user already typed is not wiped by a resume that lacks that field.
 * Form fields with no parsed counterpart (company, work mode) and fields
 * the form does not hold (email, phone) are simply not mapped.
 */

/** Structural subset of the parsed draft the form can use. */
export type ParsedResumeDraft = {
  fullName: string
  title: string
  skills: readonly string[]
  location: string | null
  workAuthorization: string | null
  experienceYears: number | null
  rateUsd: number | null
  availability: string
  linkedinUrl?: string | null
}

/** The Add Candidate form fields a parsed resume can fill, all as strings. */
export type AddCandidateFormFields = {
  firstName: string
  lastName: string
  title: string
  skillsCsv: string
  location: string
  workAuthorization: string
  rateUsd: string
  experienceYears: string
  availability: string
  linkedinUrl: string
}

const AVAILABILITY_VALUES = ["available", "on_project", "on_hold", "unavailable"] as const

function textOrCurrent(parsed: string | null | undefined, current: string): string {
  const value = (parsed ?? "").trim()
  return value || current
}

function numberOrCurrent(parsed: number | null | undefined, current: string): string {
  return parsed != null && Number.isFinite(parsed) ? String(parsed) : current
}

/**
 * Next form values after filling from a parsed resume. The name is split
 * with the shared splitFullName; each part overrides only when the parsed
 * name actually produced it (a one-word name never clears a typed last
 * name, and an empty parsed name changes neither).
 */
export function formFieldsFromParsedResume(
  draft: ParsedResumeDraft,
  current: AddCandidateFormFields,
): AddCandidateFormFields {
  const name = splitFullName(draft.fullName ?? "")
  const skills = draft.skills.map((skill) => skill.trim()).filter(Boolean)
  return {
    firstName: name.firstName.trim() || current.firstName,
    lastName: name.lastName.trim() || current.lastName,
    title: textOrCurrent(draft.title, current.title),
    skillsCsv: skills.length > 0 ? skills.join(", ") : current.skillsCsv,
    location: textOrCurrent(draft.location, current.location),
    workAuthorization: textOrCurrent(draft.workAuthorization, current.workAuthorization),
    rateUsd: numberOrCurrent(draft.rateUsd, current.rateUsd),
    experienceYears: numberOrCurrent(draft.experienceYears, current.experienceYears),
    availability: (AVAILABILITY_VALUES as readonly string[]).includes(draft.availability)
      ? draft.availability
      : current.availability,
    linkedinUrl: textOrCurrent(draft.linkedinUrl, current.linkedinUrl),
  }
}
