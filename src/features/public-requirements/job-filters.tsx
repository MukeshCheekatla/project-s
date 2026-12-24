import { useEffect, useState, type FormEvent, type ReactNode } from "react"

import { Button } from "@/components/wrappers/button"
import { Input } from "@/components/wrappers/input"
import { Label } from "@/components/wrappers/label"
import { SelectField } from "@/components/wrappers/select"
import { COMPENSATION_OPTIONS, JOB_CATEGORY_MAJOR_GROUPS, US_STATES, WORK_AUTHORIZATION_LABELS } from "@/features/discovery"
import { FilterKeyword, FilterResetButton } from "@/features/shell"

import { DEFAULT_REQUIREMENT_FILTERS, type RequirementFilters } from "./functions"

const TYPES = ["all", "c2c", "w2", "c2h", "fulltime"] as const
const MODES = ["all", "remote", "onsite", "hybrid"] as const
const WORK_TYPES = ["any", "remote", "hybrid", "onsite", "travel"] as const
const JOB_TYPES = [
  "all",
  "fulltime",
  "w2",
  "c2h-w2",
  "c2c",
  "c2h-c2c",
  "contract1099",
  "parttime",
  "temporary",
  "internship",
  "commission",
  "fraction",
] as const
const POSTED = ["any", "24h", "3d", "5d", "7d", "14d", "15d", "30d"] as const
const EXPERIENCE = ["all", "entry", "mid", "senior"] as const
const EXPERIENCE_LEVELS = ["all", "entry", "mid", "senior", "lead", "manager", "executive"] as const
const EDUCATION_LEVELS = ["all", "highschool", "associate", "bachelor", "master", "doctorate"] as const
const COMPENSATION_LEVELS = [
  "all",
  "h15",
  "h30",
  "h45",
  "h60",
  "h80",
  "h100",
  "y24000",
  "y35000",
  "y60000",
  "y80000",
  "y100000",
  "y125000",
  "y150000",
] as const
const SECURITY_CLEARANCE_LEVELS = [
  "all",
  "confidential",
  "secret",
  "top-secret",
  "sensitive",
  "public-trust",
  "homeland-security",
  "dept-of-energy",
  "ts-sci",
  "ts-sci-polygraph",
  "intelligence",
  "q-clearance",
  "l-clearance",
  "yankee-white",
  "sap",
] as const
const SORTS = ["publishedAt.desc", "publishedAt.asc", "title.asc", "title.desc", "rateUsd.asc", "rateUsd.desc"] as const

export type JobListSearch = RequirementFilters & { page: number; pageSize: number; sort: string }
export type JobSearchInput = Partial<RequirementFilters> & { page?: number; pageSize?: number; sort?: string }

export const DEFAULT_JOB_SEARCH: JobListSearch = {
  ...DEFAULT_REQUIREMENT_FILTERS,
  page: 1,
  pageSize: 20,
  sort: "publishedAt.desc",
}

function str(value: unknown): string {
  return typeof value === "string" ? value : ""
}

function pick<T extends string>(allowed: readonly T[], value: unknown, fallback: T): T {
  const text = str(value)
  return (allowed as readonly string[]).includes(text) ? (text as T) : fallback
}

/** URL search validator: keeps only non-default values, so the URL stays short. */
export function validateJobSearch(search: Record<string, unknown>): JobSearchInput {
  const out: JobSearchInput = {}
  const set = <K extends keyof RequirementFilters>(key: K, value: RequirementFilters[K]) => {
    if (value !== DEFAULT_REQUIREMENT_FILTERS[key] && value !== "") out[key] = value
  }

  set("q", str(search.q).slice(0, 100))
  set("type", pick(TYPES, search.type, "all"))
  set("mode", pick(MODES, search.mode, "all"))
  set("company", str(search.company).slice(0, 120))
  set("state", str(search.state).slice(0, 80))
  set("city", (str(search.city) || str(search.location)).slice(0, 80))
  set("minRate", str(search.minRate).slice(0, 10))
  set("maxRate", str(search.maxRate).slice(0, 10))
  set("posted", pick(POSTED, search.posted, "any"))
  set("visa", str(search.visa).slice(0, 40))
  set("experience", pick(EXPERIENCE, search.experience, "all"))
  set("workType", pick(WORK_TYPES, search.workType, "any"))
  set("jobType", pick(JOB_TYPES, search.jobType, "all"))
  set("education", pick(EDUCATION_LEVELS, search.education, "all"))
  set("compensation", pick(COMPENSATION_LEVELS, search.compensation, "all"))
  set("securityClearance", pick(SECURITY_CLEARANCE_LEVELS, search.securityClearance, "all"))
  set(
    "category",
    (JOB_CATEGORY_MAJOR_GROUPS as readonly string[]).includes(str(search.category)) ? str(search.category) : "",
  )
  set("experienceLevel", pick(EXPERIENCE_LEVELS, search.experienceLevel, "all"))

  const rawPage = typeof search.page === "number" ? search.page : Number(search.page)
  const page = Number.isFinite(rawPage) && rawPage > 1 ? Math.floor(rawPage) : 1
  if (page > 1) out.page = page
  const rawPageSize = typeof search.pageSize === "number" ? search.pageSize : Number(search.pageSize)
  const pageSize = rawPageSize === 10 || rawPageSize === 20 || rawPageSize === 50 || rawPageSize === 100 ? rawPageSize : 20
  if (pageSize !== 20) out.pageSize = pageSize
  const sort = pick(SORTS, search.sort, "publishedAt.desc")
  if (sort !== "publishedAt.desc") out.sort = sort
  return out
}

export function resolveJobSearch(search: JobSearchInput): JobListSearch {
  return { ...DEFAULT_JOB_SEARCH, ...search }
}

/** Strip defaults before writing to the URL, so the URL only carries active filters. */
export function jobSearchParams(search: JobListSearch): JobSearchInput {
  return validateJobSearch(search as unknown as Record<string, unknown>)
}

/** True when the current URL string still carries default or empty filter keys. */
export function jobSearchUrlNeedsCleanup(searchStr: string): boolean {
  const raw: Record<string, string> = {}
  for (const [key, value] of new URLSearchParams(searchStr)) raw[key] = value
  const clean = jobSearchParams(resolveJobSearch(validateJobSearch(raw)))
  const existing = new URLSearchParams(searchStr)
  const cleanParams = new URLSearchParams()
  for (const [key, value] of Object.entries(clean)) cleanParams.set(key, String(value))
  const a = [...existing.entries()].sort(([x], [y]) => x.localeCompare(y))
  const b = [...cleanParams.entries()].sort(([x], [y]) => x.localeCompare(y))
  return JSON.stringify(a) !== JSON.stringify(b)
}

export function hasActiveJobFilters(search: RequirementFilters): boolean {
  return (Object.keys(DEFAULT_REQUIREMENT_FILTERS) as Array<keyof RequirementFilters>).some(
    (key) => search[key] !== DEFAULT_REQUIREMENT_FILTERS[key],
  )
}

/** Set to true to show the extra filters again. They stay wired in the code. */
const SHOW_MORE_FILTERS = false

export type JobLocation = { city: string; state: string; label: string }

type JobFiltersProps = {
  idPrefix: string
  search: JobListSearch
  locations: JobLocation[]
  companies: string[]
  onChange: (next: JobListSearch) => void
  onReset: () => void
  showReset: boolean
  actions?: ReactNode
}

/**
 * Job filters shared by the public jobs page and the workspace jobs page.
 * Keep only the essential filters visible for now. More filter fields stay
 * supported in the URL schema, but stay hidden in the UI until needed.
 */
export function JobFilters({
  idPrefix,
  search,
  locations,
  companies,
  onChange,
  onReset,
  showReset,
  actions,
}: JobFiltersProps) {
  const [q, setQ] = useState(search.q)
  const [minRate, setMinRate] = useState(search.minRate)
  const [maxRate, setMaxRate] = useState(search.maxRate)

  useEffect(() => {
    setQ(search.q)
    setMinRate(search.minRate)
    setMaxRate(search.maxRate)
  }, [search.q, search.minRate, search.maxRate])

  useEffect(() => {
    if (q === search.q && minRate === search.minRate && maxRate === search.maxRate) return
    const timer = setTimeout(() => onChange({ ...search, q, minRate, maxRate }), 400)
    return () => clearTimeout(timer)
    // Only the typed values trigger the debounce; search and onChange are read at fire time.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q, minRate, maxRate])

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    onChange({ ...search, q, minRate, maxRate })
  }

  function handleReset() {
    setQ("")
    setMinRate("")
    setMaxRate("")
    onReset()
  }

  const stateCode = search.state.toUpperCase()
  const stateName = US_STATES.find(([code]) => code === stateCode)?.[1].toUpperCase()
  const cities = locations
    .filter((l) => {
      if (!stateCode) return true
      const locState = l.state.toUpperCase()
      return locState === stateCode || (stateName !== undefined && locState === stateName)
    })
    .map((l) => ({ value: l.city, label: l.label }))
  const cityOptions =
    search.city && !cities.some((c) => c.value === search.city)
      ? [{ value: search.city, label: search.city }, ...cities]
      : cities
  const companyOptions = [...new Set([...companies, ...(search.company ? [search.company] : [])])].sort()

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-2 border-b p-4">
      <div className="flex items-center gap-2">
        <div className="w-full max-w-2xl flex-1">
          <FilterKeyword
            id={`${idPrefix}-q`}
            label="Search jobs"
            value={q}
            onChange={setQ}
            placeholder="Search jobs by title, skill, or company"
          />
        </div>
        <Button type="submit">Search</Button>
      </div>
      <div className="flex flex-wrap items-center gap-2">
      <SelectField
        label="Job Type" labelClassName="sr-only"
        name="jobType"
        className="w-40"
        value={search.jobType}
        options={[
          { value: "all", label: "Any job type" },
          { value: "fulltime", label: "Full Time" },
          { value: "w2", label: "Contract W2" },
          { value: "c2h-w2", label: "C2H W2" },
          { value: "c2c", label: "Contract Corp-To-Corp" },
          { value: "c2h-c2c", label: "C2H Corp-To-Corp" },
          { value: "contract1099", label: "Contract 1099" },
          { value: "parttime", label: "Part Time" },
          { value: "temporary", label: "Temporary Worker" },
          { value: "internship", label: "Internship" },
          { value: "commission", label: "Commission" },
          { value: "fraction", label: "Fraction Hire" },
        ]}
        onValueChange={(v) => onChange({ ...search, jobType: (v as RequirementFilters["jobType"]) ?? "all" })}
      />
      <SelectField
        label="Work Type" labelClassName="sr-only"
        name="workType"
        className="w-36"
        value={search.workType !== "any" ? search.workType : search.mode}
        options={[
          { value: "all", label: "Any work type" },
          { value: "onsite", label: "On site" },
          { value: "remote", label: "Remote" },
          { value: "hybrid", label: "Hybrid" },
          { value: "travel", label: "Travel Jobs" },
        ]}
        onValueChange={(v) => {
          const wt = v ?? "any"
          if (wt === "travel") onChange({ ...search, mode: "all", workType: "travel" })
          else if (wt === "all") onChange({ ...search, mode: "all", workType: "any" })
          else onChange({ ...search, mode: wt as RequirementFilters["mode"], workType: "any" })
        }}
      />
      <SelectField
        label="Posted" labelClassName="sr-only"
        name="posted"
        className="w-32"
        value={search.posted}
        options={[
          { value: "any", label: "Any time" },
          { value: "24h", label: "Last 24 Hrs" },
          { value: "3d", label: "Last 3 Days" },
          { value: "5d", label: "Last 5 Days" },
          { value: "7d", label: "Last 7 Days" },
          { value: "14d", label: "Last 14 days" },
          { value: "15d", label: "Last 15 Days" },
          { value: "30d", label: "Last 30 Days" },
        ]}
        onValueChange={(v) => onChange({ ...search, posted: (v as RequirementFilters["posted"]) ?? "any" })}
      />
      <SelectField
        label="State" labelClassName="sr-only"
        name="state"
        className="w-44"
        value={stateCode || "all"}
        options={[
          { value: "all", label: "Any state" },
          ...US_STATES.map(([code, name]) => ({ value: code, label: `${name} (${code})` })),
        ]}
        onValueChange={(v) => onChange({ ...search, state: v === "all" ? "" : (v ?? ""), city: "", location: "" })}
      />
      <SelectField
        label="City" labelClassName="sr-only"
        name="city"
        className="w-32"
        value={search.state && search.city ? search.city : "all"}
        disabled={!stateCode}
        options={[{ value: "all", label: "Any city" }, ...cityOptions]}
        onValueChange={(v) => onChange({ ...search, city: v === "all" ? "" : (v ?? ""), location: "" })}
      />
      {SHOW_MORE_FILTERS ? (
        <>
          <SelectField
            label="Work Authorization" labelClassName="sr-only"
            name="visa"
            className="w-48"
            value={search.visa || "all"}
            options={[
              { value: "all", label: "Any authorization" },
              ...WORK_AUTHORIZATION_LABELS.map((label) => ({ value: label, label })),
            ]}
            onValueChange={(v) => onChange({ ...search, visa: v === "all" ? "" : (v ?? "") })}
          />
          <SelectField
            label="Experience Level" labelClassName="sr-only"
            name="experience"
            className="w-44"
            value={search.experienceLevel !== "all" ? search.experienceLevel : search.experience}
            options={[
              { value: "all", label: "All levels" },
              { value: "entry", label: "Jr/Entry Level" },
              { value: "mid", label: "Mid Level" },
              { value: "senior", label: "Senior Level" },
              { value: "lead", label: "Lead Position" },
              { value: "manager", label: "Manager" },
              { value: "executive", label: "CTO / CFO / CEO / CIO" },
            ]}
            onValueChange={(v) => {
              const level = (v as RequirementFilters["experienceLevel"]) ?? "all"
              if (level === "lead" || level === "manager" || level === "executive") {
                onChange({ ...search, experience: "all", experienceLevel: level })
              } else {
                onChange({ ...search, experience: level, experienceLevel: "all" })
              }
            }}
          />
          <SelectField
            label="Education" labelClassName="sr-only"
            name="education"
            className="w-48"
            value={search.education}
            options={[
              { value: "all", label: "Any education" },
              { value: "highschool", label: "High School Diploma" },
              { value: "associate", label: "Associate Degree" },
              { value: "bachelor", label: "Bachelor's Degree" },
              { value: "master", label: "Master's Degree" },
              { value: "doctorate", label: "Doctorate Degree" },
            ]}
            onValueChange={(v) => onChange({ ...search, education: (v as RequirementFilters["education"]) ?? "all" })}
          />
          <SelectField
            label="Compensation" labelClassName="sr-only"
            name="compensation"
            className="w-52"
            value={search.compensation}
            options={[
              { value: "all", label: "Any compensation" },
              ...COMPENSATION_OPTIONS.map((o) => ({ value: o.value, label: o.label })),
            ]}
            onValueChange={(v) => onChange({ ...search, compensation: (v as RequirementFilters["compensation"]) ?? "all" })}
          />
          <SelectField
            label="Security Clearance" labelClassName="sr-only"
            name="securityClearance"
            className="w-56"
            value={search.securityClearance}
            options={[
              { value: "all", label: "Any clearance" },
              { value: "confidential", label: "Confidential" },
              { value: "secret", label: "Secret" },
              { value: "top-secret", label: "Top Secret" },
              { value: "sensitive", label: "Sensitive" },
              { value: "public-trust", label: "Public Trust" },
              { value: "homeland-security", label: "Dept of Homeland Security" },
              { value: "dept-of-energy", label: "Dept of Energy" },
              { value: "ts-sci", label: "Top Secret/SCI" },
              { value: "ts-sci-polygraph", label: "TS/SCI with Polygraph" },
              { value: "intelligence", label: "Intelligence Agencies (NSA, CIA)" },
              { value: "q-clearance", label: "Q Clearance" },
              { value: "l-clearance", label: "L Clearance" },
              { value: "yankee-white", label: "Yankee White" },
              { value: "sap", label: "Special Access Program" },
            ]}
            onValueChange={(v) =>
              onChange({ ...search, securityClearance: (v as RequirementFilters["securityClearance"]) ?? "all" })
            }
          />
          <SelectField
            label="Job Category" labelClassName="sr-only"
            name="category"
            className="w-56"
            value={search.category || "all"}
            options={[
              { value: "all", label: "Any category" },
              ...JOB_CATEGORY_MAJOR_GROUPS.map((g) => ({ value: g, label: g })),
            ]}
            onValueChange={(v) => onChange({ ...search, category: v === "all" ? "" : (v ?? "") })}
          />
          <SelectField
            label="Company" labelClassName="sr-only"
            name="company"
            className="w-48"
            value={search.company || "all"}
            options={[
              { value: "all", label: "Any company" },
              ...companyOptions.map((c) => ({ value: c, label: c })),
            ]}
            onValueChange={(v) => onChange({ ...search, company: v === "all" ? "" : (v ?? "") })}
          />
          <div className="flex flex-col">
            <Label htmlFor={`${idPrefix}-min-rate`} className="sr-only">Min rate ($/hr)</Label>
            <Input
              id={`${idPrefix}-min-rate`}
              type="number"
              min="0"
              value={minRate}
              onChange={(e) => setMinRate(e.target.value)}
              className="w-28"
              placeholder="Min $"
            />
          </div>
          <div className="flex flex-col">
            <Label htmlFor={`${idPrefix}-max-rate`} className="sr-only">Max rate ($/hr)</Label>
            <Input
              id={`${idPrefix}-max-rate`}
              type="number"
              min="0"
              value={maxRate}
              onChange={(e) => setMaxRate(e.target.value)}
              className="w-28"
              placeholder="Max $"
            />
          </div>
          <SelectField
            label="Sort" labelClassName="sr-only"
            name="sort"
            className="w-44"
            value={search.sort}
            options={[
              { value: "publishedAt.desc", label: "Newest first" },
              { value: "publishedAt.asc", label: "Oldest first" },
              { value: "title.asc", label: "Title A-Z" },
              { value: "title.desc", label: "Title Z-A" },
              { value: "rateUsd.asc", label: "Rate low to high" },
              { value: "rateUsd.desc", label: "Rate high to low" },
            ]}
            onValueChange={(v) => onChange({ ...search, sort: v ?? "publishedAt.desc" })}
          />
        </>
      ) : null}
      {actions}
      {showReset ? <FilterResetButton onClick={handleReset} /> : null}
      </div>
    </form>
  )
}
