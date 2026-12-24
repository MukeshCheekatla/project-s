import { useEffect, useState, type FormEvent } from "react"

import { Button } from "@/components/wrappers/button"
import { Input } from "@/components/wrappers/input"
import { Label } from "@/components/wrappers/label"
import { SelectField } from "@/components/wrappers/select"
import { US_STATES } from "@/features/discovery"
import { FilterKeyword, FilterResetButton } from "@/features/shell"

import type { PublicConsultantFilters } from "./public"

const MODES = ["all", "remote", "onsite", "hybrid"] as const
const VISAS = ["H1B", "H1B (T)", "GC", "GC-EAD", "USC", "OPT", "CPT", "EAD", "H4EAD"] as const
const SORTS = ["updatedAt.desc", "rateUsd.asc", "rateUsd.desc", "experienceYears.desc"] as const

export type ConsultantListSearch = PublicConsultantFilters & {
  sort: string
  page: number
  pageSize: number
}

export type ConsultantSearchInput = Partial<PublicConsultantFilters> & {
  sort?: string
  page?: number
  pageSize?: number
}

export const DEFAULT_CONSULTANT_SEARCH: ConsultantListSearch = {
  q: "",
  skills: "",
  mode: "all",
  visa: "",
  state: "",
  city: "",
  minRate: "",
  sort: "updatedAt.desc",
  page: 1,
  pageSize: 20,
}

function str(value: unknown): string {
  return typeof value === "string" ? value : ""
}

function pick<T extends string>(allowed: readonly T[], value: unknown, fallback: T): T {
  const text = str(value)
  return (allowed as readonly string[]).includes(text) ? (text as T) : fallback
}

/** URL validator: keeps only non-default values, so the URL stays short. */
export function validateConsultantSearch(search: Record<string, unknown>): ConsultantSearchInput {
  const out: ConsultantSearchInput = {}
  const set = <K extends keyof PublicConsultantFilters>(key: K, value: PublicConsultantFilters[K]) => {
    if (value !== DEFAULT_CONSULTANT_SEARCH[key] && value !== "") out[key] = value
  }

  set("q", str(search.q).slice(0, 200))
  set("skills", str(search.skills).slice(0, 200))
  set("mode", pick(MODES, search.mode, "all"))
  set("visa", str(search.visa).slice(0, 40))
  set("state", str(search.state).slice(0, 80))
  set("city", str(search.city).slice(0, 80))
  set("minRate", str(search.minRate).slice(0, 10))
  const sort = pick(SORTS, search.sort, "updatedAt.desc")
  if (sort !== "updatedAt.desc") out.sort = sort
  const rawPage = typeof search.page === "number" ? search.page : Number(search.page)
  const page = Number.isFinite(rawPage) && rawPage > 1 ? Math.floor(rawPage) : 1
  if (page > 1) out.page = page
  const rawPageSize = typeof search.pageSize === "number" ? search.pageSize : Number(search.pageSize)
  const pageSize = rawPageSize === 10 || rawPageSize === 20 || rawPageSize === 50 || rawPageSize === 100 ? rawPageSize : 20
  if (pageSize !== 20) out.pageSize = pageSize
  return out
}

export function resolveConsultantSearch(search: ConsultantSearchInput): ConsultantListSearch {
  return { ...DEFAULT_CONSULTANT_SEARCH, ...search }
}

/** Strip defaults before writing to the URL. */
export function consultantSearchParams(search: ConsultantListSearch): ConsultantSearchInput {
  return validateConsultantSearch(search as unknown as Record<string, unknown>)
}

/** True when the current URL string still carries default or empty filter keys. */
export function consultantSearchUrlNeedsCleanup(searchStr: string): boolean {
  const raw: Record<string, string> = {}
  for (const [key, value] of new URLSearchParams(searchStr)) raw[key] = value
  const clean = consultantSearchParams(resolveConsultantSearch(validateConsultantSearch(raw)))
  const existing = new URLSearchParams(searchStr)
  const cleanParams = new URLSearchParams()
  for (const [key, value] of Object.entries(clean)) cleanParams.set(key, String(value))
  const a = [...existing.entries()].sort(([x], [y]) => x.localeCompare(y))
  const b = [...cleanParams.entries()].sort(([x], [y]) => x.localeCompare(y))
  return JSON.stringify(a) !== JSON.stringify(b)
}

export function hasActiveConsultantFilters(search: PublicConsultantFilters): boolean {
  return (Object.keys(DEFAULT_CONSULTANT_SEARCH) as Array<keyof PublicConsultantFilters>).some(
    (key) => search[key] !== DEFAULT_CONSULTANT_SEARCH[key],
  )
}

export function PublicCandidateFilters({
  idPrefix,
  search,
  onChange,
  onReset,
  showReset,
}: {
  idPrefix: string
  search: ConsultantListSearch
  onChange: (next: ConsultantListSearch) => void
  onReset: () => void
  showReset: boolean
}) {
  const [q, setQ] = useState(search.q)
  const [city, setCity] = useState(search.city)
  const [minRate, setMinRate] = useState(search.minRate)

  useEffect(() => {
    setQ(search.q)
    setCity(search.city)
    setMinRate(search.minRate)
  }, [search.q, search.city, search.minRate])

  useEffect(() => {
    if (q === search.q && city === search.city && minRate === search.minRate) return
    const timer = setTimeout(() => onChange({ ...search, q, city, minRate }), 400)
    return () => clearTimeout(timer)
    // Only the typed values trigger the debounce; search and onChange are read at fire time.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q, city, minRate])

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    onChange({ ...search, q, city, minRate })
  }

  function handleReset() {
    setQ("")
    setCity("")
    setMinRate("")
    onReset()
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-2 border-b p-4">
      <div className="flex items-center gap-2">
        <div className="w-full max-w-2xl flex-1">
          <FilterKeyword
            id={`${idPrefix}-q`}
            label="Search consultants"
            value={q}
            onChange={setQ}
            placeholder="Search consultants by name, skill, title, or location"
          />
        </div>
        <Button type="submit">Search</Button>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <SelectField
          label="Work Type" labelClassName="sr-only"
          name="mode"
          className="w-36"
          value={search.mode}
          options={[
            { value: "all", label: "Any work type" },
            { value: "onsite", label: "On site" },
            { value: "remote", label: "Remote" },
            { value: "hybrid", label: "Hybrid" },
          ]}
          onValueChange={(v) => onChange({ ...search, mode: (v as PublicConsultantFilters["mode"]) ?? "all" })}
        />
        <SelectField
          label="Visa" labelClassName="sr-only"
          name="visa"
          className="w-36"
          value={search.visa || "any"}
          options={[
            { value: "any", label: "Any visa" },
            ...VISAS.map((visa) => ({ value: visa, label: visa })),
          ]}
          onValueChange={(v) => onChange({ ...search, visa: v === "any" ? "" : (v ?? "") })}
        />
        <SelectField
          label="State" labelClassName="sr-only"
          name="state"
          className="w-48"
          value={search.state || "any"}
          options={[
            { value: "any", label: "Any state" },
            ...US_STATES.map(([code, name]) => ({ value: code, label: `${name} (${code})` })),
          ]}
          onValueChange={(v) => onChange({ ...search, state: v === "any" ? "" : (v ?? "") })}
        />
        <div className="flex w-32 flex-col">
          <Label htmlFor={`${idPrefix}-city`} className="sr-only">City</Label>
          <Input
            id={`${idPrefix}-city`}
            value={city}
            onChange={(event) => setCity(event.target.value)}
            placeholder="City"
          />
        </div>
        <div className="flex w-28 flex-col">
          <Label htmlFor={`${idPrefix}-min-rate`} className="sr-only">Min rate ($/hr)</Label>
          <Input
            id={`${idPrefix}-min-rate`}
            type="number"
            min={0}
            placeholder="Min $"
            value={minRate}
            onChange={(event) => setMinRate(event.target.value)}
          />
        </div>
        {showReset ? <FilterResetButton onClick={handleReset} /> : null}
      </div>
    </form>
  )
}
