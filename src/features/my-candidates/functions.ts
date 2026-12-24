import { createServerFn } from "@tanstack/react-start"
import { z } from "zod"

import { availabilitySchema } from "@/contracts/availability"
import { createBench, listBenches, renameBench, saveBenchFields } from "@/features/bench/functions"
import type { BenchField } from "@/features/bench"
import {
  createCandidate,
  importConsultantWorkbookSheets,
  listCandidatesPage,
  previewConsultantWorkbook,
} from "@/features/candidates/functions"
import {
  candidateEmailSchema,
  candidateLinkedinUrlSchema,
  candidatePhoneSchema,
  deleteCandidate,
  updateCandidate,
} from "@/features/candidates/edit-functions"
import type { CandidateListItem } from "@/features/candidates/server"
import { listClients, listRequirements } from "@/features/requirements/functions"
import {
  importSubmissionSheets,
  listSubmissions,
  submitToRequirement,
} from "@/features/submissions/functions"
import { importInterviewSheets } from "@/features/interviews/functions"
import { classifyTabs, type PlannedTab } from "./tab-classifier"
import { parsePastedConsultant } from "./paste-parse"

export type MyCandidateRow = {
  id: string
  benchId: string | null
  fullName: string
  title: string | null
  skills: string[]
  location: string | null
  workAuthorization: string | null
  rateUsd: number | null
  experienceYears: number | null
  availability: string | null
  companyName: string | null
  workMode: string | null
  linkedinUrl: string | null
  email: string | null
  phone: string | null
}

export type BenchOption = { id: string; name: string; fields: BenchField[] }
export type OpenJobOption = { id: string; title: string; clientName: string }
export type SubmissionRow = {
  id: string
  status: string
  candidateId: string | null
  requirementId: string | null
  createdAt: string | null
}
export type HotlistSheet = { name: string; rowCount: number | null }

/** Only a missing session is a sign-in state; every other failure must surface. */
function isUnauthorized(error: unknown): boolean {
  return error instanceof Error && error.message === "Unauthorized"
}

function failure(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback
}

function dayString(value: Date | null): string | null {
  return value ? value.toISOString().slice(0, 10) : null
}

function toCandidate(row: CandidateListItem): MyCandidateRow {
  return {
    id: row.id,
    benchId: row.benchId,
    fullName: row.fullName,
    title: row.title,
    skills: row.skills,
    location: row.location,
    workAuthorization: row.workAuthorization,
    rateUsd: row.rateUsd,
    experienceYears: row.experienceYears,
    availability: row.availability,
    companyName: row.companyName,
    workMode: row.workMode,
    linkedinUrl: row.linkedinUrl,
    email: row.email,
    phone: row.phone,
  }
}

export const getMyCandidatesFn = createServerFn({ method: "GET" })
  .validator((input: unknown) =>
    z.object({
      q: z.string().trim().max(200).default(""),
      availability: z.enum(["all", "available", "on_project", "on_hold", "unavailable"]).default("all"),
      benchId: z.string().trim().min(1).max(120).optional(),
      page: z.number().int().min(1).default(1),
      pageSize: z.number().int().min(1).max(100).default(20),
      sort: z
        .enum([
          'position.asc',
          'fullName.asc',
          'fullName.desc',
          'experienceYears.asc',
          'experienceYears.desc',
          'rateUsd.asc',
          'rateUsd.desc',
          'updatedAt.asc',
          'updatedAt.desc',
        ])
        .default('position.asc'),
    }).parse(input ?? {}),
  )
  .handler(async ({ data }) => {
    try {
      const benches: BenchOption[] = (await listBenches()).map((b) => ({ id: b.id, name: b.name, fields: b.fields }))
      // A requested bench wins only when it is still one of this team's tables.
      const benchId = benches.find((b) => b.id === data.benchId)?.id ?? benches[0]?.id
      if (!benchId) {
        return { status: "empty-bench" as const, benches, benchId: null, candidates: [], openJobs: [], total: 0, page: 1, pageSize: data.pageSize, pageCount: 1, benchTotal: 0, availableTotal: 0 }
      }
      const [pageResult, benchTotalResult, availableResult, jobRows, clientRows] = await Promise.all([
        listCandidatesPage({ data: { q: data.q, availability: data.availability, benchId, page: data.page, pageSize: data.pageSize, sort: data.sort } }),
        listCandidatesPage({ data: { q: "", availability: "all", benchId, page: 1, pageSize: 1 } }),
        listCandidatesPage({ data: { q: "", availability: "available", benchId, page: 1, pageSize: 1 } }),
        listRequirements({ data: { q: "", status: "open" } }),
        listClients({ data: {} }),
      ])
      const clientNameById = new Map(clientRows.map((c) => [c.id, c.name]))
      const ownJobs: OpenJobOption[] = jobRows.map((r) => ({
        id: r.id,
        title: r.title,
        clientName: clientNameById.get(r.clientId) ?? "Unknown client",
      }))
      // Public marketplace jobs are valid submit targets too — without them a
      // bench team's dialog is empty even though open jobs exist.
      let publicJobs: OpenJobOption[] = []
      try {
        const { listPublicRequirements } = await import("@/api/public")
        const { parsePublicRequirementFilters } = await import("@/api/public")
        const rows = await listPublicRequirements(
          parsePublicRequirementFilters({ q: "", employmentType: "all", workMode: "all", limit: "50" }),
        )
        publicJobs = rows.map((r) => ({ id: r.id, title: r.title, clientName: "Public listing" }))
      } catch (error) {
        console.warn("[my-candidates] public jobs load failed", error instanceof Error ? error.name : "UnknownError")
        publicJobs = []
      }
      const seenJobIds = new Set(ownJobs.map((j) => j.id))
      const openJobs: OpenJobOption[] = [
        ...ownJobs,
        ...publicJobs.filter((j) => !seenJobIds.has(j.id)),
      ]
      return {
        status: "ok" as const,
        benches,
        benchId,
        candidates: pageResult.items.map(toCandidate),
        openJobs,
        total: pageResult.total,
        page: pageResult.page,
        pageSize: pageResult.pageSize,
        pageCount: pageResult.pageCount,
        benchTotal: benchTotalResult.total,
        availableTotal: availableResult.total,
      }
    } catch (error) {
      if (!isUnauthorized(error)) throw error
      return { status: "needs-sign-in" as const, benches: [], benchId: null, candidates: [], openJobs: [], total: 0, page: 1, pageSize: data.pageSize, pageCount: 1, benchTotal: 0, availableTotal: 0 }
    }
  })

export const createCandidateFn = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z.object({
      benchId: z.string().min(1),
      fullName: z.string().trim().min(1).max(120),
      firstName: z.string().trim().min(1).max(60).optional(),
      lastName: z.string().trim().min(1).max(60).optional(),
      title: z.string().trim().min(1).max(120),
      skillsCsv: z.string().trim().max(2000).default(""),
      location: z.string().trim().max(120).optional(),
      workAuthorization: z.string().trim().max(40).optional(),
      rateUsd: z.string().trim().max(10).regex(/^\d+(\.\d+)?$/, 'Enter a rate like 120').optional(),
      experienceYears: z.string().trim().max(10).regex(/^\d+(\.\d+)?$/, 'Enter years like 8').optional(),
      availability: availabilitySchema.default("available"),
      workMode: z.enum(["onsite", "remote", "hybrid"]).optional(),
      companyName: z.string().trim().max(120).optional(),
      linkedinUrl: z.string().trim().max(300).optional(),
      email: z.string().trim().max(254).optional(),
      phone: z.string().trim().max(40).optional(),
    }).parse(input),
  )
  .handler(async ({ data }) => {
    try {
      const skills = data.skillsCsv.split(",").map((s) => s.trim()).filter(Boolean).slice(0, 30)
      const rate = data.rateUsd ? Math.round(Number(data.rateUsd)) : undefined
      const experience = data.experienceYears ? Math.round(Number(data.experienceYears)) : undefined
      await createCandidate({
        data: {
          benchId: data.benchId,
          fullName: data.fullName,
          firstName: data.firstName,
          lastName: data.lastName,
          title: data.title,
          skills,
          location: data.location || undefined,
          workAuthorization: data.workAuthorization || undefined,
          rateUsd: rate !== undefined && Number.isFinite(rate) ? rate : undefined,
          experienceYears:
            experience !== undefined && Number.isFinite(experience) ? experience : undefined,
          availability: data.availability,
          workMode: data.workMode,
          companyName: data.companyName || undefined,
          linkedinUrl: data.linkedinUrl || undefined,
          email: data.email || undefined,
          phone: data.phone || undefined,
        },
      })
      return { ok: true as const, message: null as string | null }
    } catch (error) {
      return { ok: false as const, message: failure(error, "Could not add this candidate") }
    }
  })

/**
 * Paste-resume helper: plain text in, simple field guesses out (existing
 * ingest parser). No file parsing, no extraction engine — the user reviews
 * and edits every field in the Add form before saving.
 */
export const parsePastedResumeFn = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z.object({
      text: z.string().trim().min(1).max(200_000),
      fullName: z.string().trim().max(120).optional(),
      title: z.string().trim().max(120).optional(),
    }).parse(input),
  )
  .handler(async ({ data }) => {
    try {
      const draft = parsePastedConsultant(data.text, {
        fullName: data.fullName || undefined,
        title: data.title || undefined,
      })
      return { ok: true as const, draft, message: null as string | null }
    } catch (error) {
      return { ok: false as const, draft: null, message: failure(error, "Could not read that resume text") }
    }
  })

/**
 * Pasted-text hotlist: blocks split on blank lines, each parsed simply and
 * created on the bench. Reports per-block failures instead of failing all.
 */
export const importPastedHotlistFn = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z.object({
      benchId: z.string().min(1),
      text: z.string().trim().min(1).max(500_000),
    }).parse(input),
  )
  .handler(async ({ data }) => {
    const blocks = data.text.split(/\n\s*\n/).map((b) => b.trim()).filter(Boolean).slice(0, 200)
    let imported = 0
    const failures: Array<{ label: string; message: string }> = []
    for (const [index, block] of blocks.entries()) {
      try {
        const draft = parsePastedConsultant(block)
        await createCandidate({
          data: {
            benchId: data.benchId,
            fullName: draft.fullName,
            title: draft.title,
            skills: draft.skills,
            location: draft.location || undefined,
            workAuthorization: draft.workAuthorization || undefined,
            rateUsd: draft.rateUsd ?? undefined,
            experienceYears: draft.experienceYears ?? undefined,
            availability: draft.availability,
            linkedinUrl: draft.linkedinUrl || undefined,
            email: draft.email || undefined,
            phone: draft.phone || undefined,
          },
        })
        imported += 1
      } catch (error) {
        const firstLine = block.split("\n")[0]?.trim().slice(0, 60) ?? ""
        failures.push({
          label: firstLine ? "Block " + (index + 1) + ": " + firstLine : "Block " + (index + 1),
          message: failure(error, "Could not parse one block"),
        })
      }
    }
    return {
      ok: imported > 0,
      imported,
      failed: failures.length,
      failures: failures.slice(0, 50),
      message: imported > 0 ? null : (failures[0]?.message ?? "No consultants found in that text"),
    }
  })

export const createBenchFn = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z.object({ name: z.string().trim().min(1).max(60) }).parse(input),
  )
  .handler(async ({ data }) => {
    try {
      const bench = await createBench({ data })
      return {
        ok: true as const,
        bench: { id: bench.id, name: bench.name },
        message: null as string | null,
      }
    } catch (error) {
      return {
        ok: false as const,
        bench: null as { id: string; name: string } | null,
        message: failure(error, "Could not create this bench"),
      }
    }
  })

export const renameBenchFn = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z.object({ id: z.string().min(1), name: z.string().trim().min(1).max(60) }).parse(input),
  )
  .handler(async ({ data }) => {
    try {
      await renameBench({ data })
      return { ok: true as const, message: null as string | null }
    } catch (error) {
      return { ok: false as const, message: failure(error, "Could not rename this bench") }
    }
  })

const benchFieldInputSchema = z.object({
  key: z.string().min(1),
  label: z.string().trim().min(1).max(60),
  type: z.enum(["text", "number", "dropdown"]),
  options: z.array(z.string().trim().min(1)).max(50),
  hidden: z.boolean(),
})

/** Save one bench table's custom fields (same contract as bench saveBenchFields). */
export const saveBenchFieldsFn = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z.object({
      benchId: z.string().min(1),
      fields: z.array(benchFieldInputSchema).min(1).max(60),
    }).parse(input),
  )
  .handler(async ({ data }) => {
    try {
      await saveBenchFields({ data })
      return { ok: true as const, message: null as string | null }
    } catch (error) {
      return { ok: false as const, message: failure(error, "Could not save the bench fields") }
    }
  })

export const updateCandidateFn = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z.object({
      id: z.string().min(1),
      fullName: z.string().trim().min(1).max(120).optional(),
      firstName: z.string().trim().min(1).max(60).optional(),
      lastName: z.string().trim().min(1).max(60).optional(),
      title: z.string().trim().min(1).max(120).optional(),
      location: z.string().trim().max(120).optional(),
      rateUsd: z.number().int().nonnegative().nullable().optional(),
      availability: availabilitySchema.optional(),
      workMode: z.enum(["onsite", "remote", "hybrid"]).optional(),
      linkedinUrl: candidateLinkedinUrlSchema,
      email: candidateEmailSchema,
      phone: candidatePhoneSchema,
    }).parse(input),
  )
  .handler(async ({ data }) => {
    try {
      await updateCandidate({ data })
      return { ok: true as const, message: null as string | null }
    } catch (error) {
      return { ok: false as const, message: failure(error, "Could not update this candidate") }
    }
  })

export const deleteCandidateFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => z.object({ id: z.string().min(1) }).parse(input))
  .handler(async ({ data }) => {
    try {
      await deleteCandidate({ data })
      return { ok: true as const, message: null as string | null }
    } catch (error) {
      return { ok: false as const, message: failure(error, "Could not delete this candidate") }
    }
  })

export const submitToJobFn = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z.object({
      candidateId: z.string().min(1),
      requirementId: z.string().min(1),
      rateUsd: z.number().int().nonnegative().optional(),
    }).parse(input),
  )
  .handler(async ({ data }) => {
    try {
      await submitToRequirement({ data })
      return { ok: true as const, message: null as string | null }
    } catch (error) {
      return { ok: false as const, message: failure(error, "Could not submit this candidate") }
    }
  })

export const listSubmissionsFn = createServerFn({ method: "GET" })
  .validator((input: unknown) => z.object({ candidateId: z.string().min(1) }).parse(input))
  .handler(async ({ data }) => {
    const rows = await listSubmissions({
      data: { candidateId: data.candidateId, status: "all", chain: "all", month: "all" },
    })
    const items: SubmissionRow[] = rows.map((r) => ({
      id: r.id,
      status: r.status,
      candidateId: r.candidateId,
      requirementId: r.requirementId,
      createdAt: dayString(r.createdAt),
    }))
    return { items }
  })

export const previewHotlistFn = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z.object({ base64: z.string().min(16).max(20_000_000) }).parse(input),
  )
  .handler(async ({ data }) => {
    try {
      const result = await previewConsultantWorkbook({ data: { base64: data.base64 } })
      const sheets: HotlistSheet[] = result.sheets.map((s) => ({ name: s.name, rowCount: s.rowCount }))
      return { ok: true as const, sheets, message: null as string | null }
    } catch (error) {
      return { ok: false as const, sheets: [] as HotlistSheet[], message: failure(error, "Could not preview this workbook") }
    }
  })

export type { PlannedTab }

/**
 * Migration plan: classify every tab (bench / submissions / skip) from its
 * headers. Replaces the old "select every sheet into the bench" behaviour.
 */
export const previewMigrationPlanFn = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z.object({ base64: z.string().min(16).max(20_000_000) }).parse(input),
  )
  .handler(async ({ data }) => {
    try {
      const result = await previewConsultantWorkbook({ data: { base64: data.base64 } })
      const plan = classifyTabs(result.sheets)
      return { ok: true as const, plan, message: null as string | null }
    } catch (error) {
      return { ok: false as const, plan: [] as PlannedTab[], message: failure(error, "Could not preview this workbook") }
    }
  })

const tabDestinationSchema = z.enum(["bench", "submissions", "interviews", "skip"])

/** Execute the reviewed plan: each tab goes only to its chosen destination. */
export const importMigrationPlanFn = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z.object({
      base64: z.string().min(16).max(20_000_000),
      plan: z.array(z.object({ name: z.string().min(1).max(120), destination: tabDestinationSchema })).min(1).max(100),
    }).parse(input),
  )
  .handler(async ({ data }) => {
    const report: Array<{ name: string; destination: string; imported: number; message: string | null }> = []
    const benchSheets = data.plan.filter((t) => t.destination === "bench").map((t) => t.name)
    const submissionSheets = data.plan.filter((t) => t.destination === "submissions").map((t) => t.name)
    const interviewSheets = data.plan.filter((t) => t.destination === "interviews").map((t) => t.name)
    if (benchSheets.length > 0) {
      try {
        const result = await importConsultantWorkbookSheets({ data: { base64: data.base64, sheets: benchSheets } })
        for (const s of result.sheets) report.push({ name: s.name, destination: "bench", imported: s.imported, message: null })
      } catch (error) {
        for (const name of benchSheets) report.push({ name, destination: "bench", imported: 0, message: failure(error, "Bench import failed") })
      }
    }
    if (submissionSheets.length > 0) {
      try {
        const result = await importSubmissionSheets({ data: { base64: data.base64, sheets: submissionSheets } })
        for (const s of result.sheets) {
          report.push({ name: s.name, destination: "submissions", imported: s.imported, message: s.duplicates > 0 ? `${s.duplicates} already imported, skipped` : null })
        }
        if (result.sheets.length === 0) report.push({ name: submissionSheets.join(", "), destination: "submissions", imported: 0, message: "No submission rows were read from those tabs" })
      } catch (error) {
        for (const name of submissionSheets) report.push({ name, destination: "submissions", imported: 0, message: failure(error, "Submissions import failed") })
      }
    }
    if (interviewSheets.length > 0) {
      try {
        const result = await importInterviewSheets({ data: { base64: data.base64, sheets: interviewSheets } })
        const sheets = Array.isArray(result) ? result : ((result as { sheets?: Array<{ name: string; imported?: number }> }).sheets ?? [])
        for (const s of sheets) report.push({ name: s.name, destination: "interviews", imported: s.imported ?? 0, message: null })
        if (sheets.length === 0) report.push({ name: interviewSheets.join(", "), destination: "interviews", imported: 0, message: "No interview rows were read from those tabs" })
      } catch (error) {
        for (const name of interviewSheets) report.push({ name, destination: "interviews", imported: 0, message: failure(error, "Interviews import failed") })
      }
    }
    for (const t of data.plan.filter((x) => x.destination === "skip")) {
      report.push({ name: t.name, destination: "skip", imported: 0, message: "Skipped" })
    }
    const imported = report.reduce((sum, r) => sum + r.imported, 0)
    // Re-uploads are safe no-ops (importKey dedup): report success with the
    // per-tab detail instead of a false "nothing imported" failure.
    const allSkipped = report.length > 0 && report.every((r) => r.destination === "skip")
    return {
      ok: !allSkipped,
      imported,
      report,
      message: allSkipped ? "All tabs were set to Skip — nothing to import" : null,
    }
  })

export const importHotlistFn = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z.object({
      base64: z.string().min(16).max(20_000_000),
      sheets: z.array(z.string().min(1).max(120)).min(1).max(30),
    }).parse(input),
  )
  .handler(async ({ data }) => {
    try {
      const result = await importConsultantWorkbookSheets({
        data: { base64: data.base64, sheets: data.sheets },
      })
      const imported = result.sheets.reduce((sum, s) => sum + s.imported, 0)
      return { ok: true as const, imported, failures: [] as Array<{ label: string; message: string }>, message: null as string | null }
    } catch (error) {
      const message = failure(error, "Could not import this workbook")
      return { ok: false as const, imported: null as number | null, failures: [{ label: "Workbook", message }], message }
    }
  })
