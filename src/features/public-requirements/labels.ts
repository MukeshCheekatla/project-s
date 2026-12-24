import type { PublicRequirement } from "@/api/public"
import type { RequirementFilters } from "./functions"

export type RequirementRow = PublicRequirement

const EMPLOYMENT_LABELS: Record<string, string> = {
  c2c: "C2C",
  w2: "W2",
  c2h: "C2H",
  fulltime: "Full-time",
}

export function employmentLabel(value: string): string {
  return EMPLOYMENT_LABELS[value] ?? value.toUpperCase()
}

export function modeLabel(value: string | null): string | null {
  if (!value) return null
  return value.charAt(0).toUpperCase() + value.slice(1)
}

export function formatRate(row: RequirementRow): string | null {
  return row.rateUsd ? `$${row.rateUsd}/hr` : null
}

export function formatExperience(row: RequirementRow): string | null {
  if (row.experienceMin != null && row.experienceMax != null) {
    return `${row.experienceMin}–${row.experienceMax} yrs`
  }
  if (row.experienceMin != null) return `${row.experienceMin}+ yrs`
  if (row.experienceMax != null) return `Up to ${row.experienceMax} yrs`
  return null
}

export function formatDate(value: string | null): string | null {
  return value ? value.slice(0, 10) : null
}

/** One-line summary used by lists, the table dialog and detail pages. */
export function metaLine(row: RequirementRow): string {
  return [
    row.location,
    employmentLabel(row.employmentType),
    modeLabel(row.workMode),
    formatRate(row),
    row.workAuthorization?.trim() || null,
  ]
    .filter(Boolean)
    .join(" · ")
}

/** Saved-alert criteria built from the current jobs-search filters (web UI parity with MCP alerts). */
export function alertCriteriaFromFilters(filters: RequirementFilters) {
  const query = [filters.q, filters.skills].filter(Boolean).join(" ")
  const name = (query ? "Jobs: " + query : "All jobs").slice(0, 120)
  const criteria: Record<string, string | number | boolean> = {}
  const workMode =
    filters.workType === "remote" || filters.workType === "hybrid" || filters.workType === "onsite"
      ? filters.workType
      : filters.mode
  if (workMode !== "all") criteria.workMode = workMode
  const employmentType = ["c2c", "w2", "c2h", "fulltime"].includes(filters.jobType)
    ? filters.jobType
    : filters.type
  if (employmentType !== "all") criteria.employmentType = employmentType
  if (filters.state) criteria.state = filters.state
  if (filters.city) criteria.city = filters.city
  if (filters.visa) criteria.visa = filters.visa
  const rateMin = Number.parseInt(filters.minRate, 10)
  if (Number.isFinite(rateMin) && rateMin > 0) criteria.rateMin = rateMin
  return { name, query, filters: criteria }
}
