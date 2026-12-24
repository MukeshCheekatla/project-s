import { createServerFn } from "@tanstack/react-start"
import { z } from "zod"

import { assertTeamCanWrite } from "@/features/billing/server"
import { findDuplicateJobs, recommendCandidates } from "@/features/discovery/functions"
import { parseRequirementDraft } from "@/features/ingest"
import { requireTeamContext } from "@/features/teams/context"
import {
  closeRequirement,
  createClient,
  createRequirement,
  listClients,
  listRequirementsPage,
  updateRequirement,
} from "@/features/requirements/functions"

export type MyRequirementRow = {
  id: string
  title: string
  location: string | null
  status: string
  employmentType: string
  workMode: string | null
  rateUsd: number | null
  experienceMin: number | null
  experienceMax: number | null
  skills: string[]
  isPublic: boolean
  expiresAt: string | null
  publishedAt: string | null
  clientId: string | null
}

export type MyClient = {
  id: string
  name: string
  kind: string
  location: string | null
}

export type RecommendedRow = {
  id: string
  fullName: string
  title: string | null
  skills: string[]
  location: string | null
  rateUsd: number | null
  score: number | null
  reasons: string[]
  gaps: string[]
}

export type DuplicateGroupRow = {
  representativeTitle: string
  score: number | null
  matches: string[]
}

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

export const getMyJobsFn = createServerFn({ method: "GET" })
  .validator((input: unknown) =>
    z.object({
      q: z.string().trim().max(120).default(""),
      status: z.enum(["open", "closed", "expired", "all"]).default("all"),
      page: z.number().int().min(1).default(1),
      pageSize: z.number().int().min(1).max(100).default(20),
    }).parse(input ?? {}),
  )
  .handler(async ({ data }) => {
    try {
      const [reqs, clients] = await Promise.all([
        listRequirementsPage({ data: { q: data.q, status: data.status, page: data.page, pageSize: data.pageSize } }),
        listClients({ data: {} }),
      ])
      const requirements: MyRequirementRow[] = reqs.items.map((r) => ({
        id: r.id,
        title: r.title,
        location: r.location,
        status: r.status,
        employmentType: r.employmentType,
        workMode: r.workMode,
        rateUsd: r.rateUsd,
        experienceMin: r.experienceMin,
        experienceMax: r.experienceMax,
        skills: r.skills,
        isPublic: r.isPublic,
        expiresAt: dayString(r.expiresAt),
        publishedAt: dayString(r.publishedAt),
        clientId: r.clientId,
      }))
      const clientRows: MyClient[] = clients.map((c) => ({
        id: c.id,
        name: c.name,
        kind: c.kind,
        location: c.location,
      }))
      return {
        status: "ok" as const,
        requirements,
        clients: clientRows,
        total: reqs.total,
        openTotal: reqs.openTotal,
        closedTotal: reqs.closedTotal,
        expiredTotal: reqs.expiredTotal,
        publicTotal: reqs.publicTotal,
        page: reqs.page,
        pageSize: reqs.pageSize,
        pageCount: reqs.pageCount,
      }
    } catch (error) {
      if (!isUnauthorized(error)) throw error
      return {
        status: "needs-sign-in" as const,
        requirements: [],
        clients: [],
        total: 0,
        openTotal: 0,
        closedTotal: 0,
        expiredTotal: 0,
        publicTotal: 0,
        page: 1,
        pageSize: data.pageSize,
        pageCount: 1,
      }
    }
  })

export const createClientFn = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z.object({
      name: z.string().trim().min(2).max(120),
      kind: z.enum(["client", "vendor", "both"]).default("client"),
      location: z.string().trim().max(120).optional(),
    }).parse(input),
  )
  .handler(async ({ data }) => {
    try {
      const scope = await requireTeamContext()
      await assertTeamCanWrite(scope)
      await createClient({ data })
      return { ok: true as const, message: null as string | null }
    } catch (error) {
      return { ok: false as const, message: failure(error, "Could not create the client") }
    }
  })

export const createRequirementFn = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z.object({
      title: z.string().trim().min(2).max(200),
      clientId: z.string().min(1),
      source: z.string().trim().min(1).max(2000),
      location: z.string().trim().max(120).optional(),
      employmentType: z.enum(["c2c", "w2", "c2h", "fulltime"]).default("c2c"),
      workMode: z.enum(["onsite", "remote", "hybrid"]).optional(),
      rateUsd: z.number().int().nonnegative().optional(),
      skillsCsv: z.string().trim().max(2000).default(""),
      description: z.string().trim().max(20_000).optional(),
      workAuthorization: z.string().trim().max(40).optional(),
      experienceMin: z.number().int().nonnegative().max(60).optional(),
      experienceMax: z.number().int().nonnegative().max(60).optional(),
      expiresAt: z.coerce.date().optional(),
      keyRequirements: z.array(z.string().trim().min(1)).max(30).optional(),
      isPublic: z.boolean().default(false),
    }).parse(input),
  )
  .handler(async ({ data }) => {
    try {
      const scope = await requireTeamContext()
      await assertTeamCanWrite(scope)
      const skills = data.skillsCsv.split(",").map((s) => s.trim()).filter(Boolean).slice(0, 30)
      await createRequirement({
        data: {
          title: data.title,
          clientId: data.clientId,
          source: data.source,
          location: data.location || undefined,
          employmentType: data.employmentType,
          workMode: data.workMode,
          rateUsd: data.rateUsd,
          skills: skills.length ? skills : undefined,
          description: data.description || undefined,
          workAuthorization: data.workAuthorization || undefined,
          experienceMin: data.experienceMin,
          experienceMax: data.experienceMax,
          expiresAt: data.expiresAt,
          keyRequirements: data.keyRequirements?.length ? data.keyRequirements : undefined,
          isPublic: data.isPublic,
        },
      })
      return { ok: true as const, message: null as string | null }
    } catch (error) {
      return { ok: false as const, message: failure(error, "Could not post the job") }
    }
  })

/**
 * Parse a pasted JD into the same draft MCP intake uses. Pure parsing: no rows
 * are written until the reviewer publishes through createRequirementFn.
 */
export const parseRequirementJdFn = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z.object({
      rawText: z.string().trim().min(20).max(20_000),
      title: z.string().trim().max(200).optional(),
    }).strict().parse(input),
  )
  .handler(async ({ data }) => {
    await requireTeamContext()
    return parseRequirementDraft(data.rawText, data.title)
  })

export const closeRequirementFn = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z.object({ id: z.string().min(1), status: z.enum(["closed", "expired"]) }).parse(input),
  )
  .handler(async ({ data }) => {
    try {
      const scope = await requireTeamContext()
      await assertTeamCanWrite(scope)
      await closeRequirement({ data })
      return { ok: true as const, message: null as string | null }
    } catch (error) {
      return { ok: false as const, message: failure(error, "Could not update this job") }
    }
  })

export const updateRequirementFn = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z.object({
      id: z.string().min(1),
      patch: z.object({
        title: z.string().trim().min(2).max(200).optional(),
        location: z.string().trim().max(120).optional(),
        rateUsd: z.number().int().nonnegative().optional(),
        expiresAt: z
          .string()
          .trim()
          .max(40)
          .refine((value) => !Number.isNaN(Date.parse(value)), 'Invalid expiry date')
          .optional(),
        status: z.enum(["open", "closed", "expired"]).optional(),
        workMode: z.enum(["onsite", "remote", "hybrid"]).optional(),
        employmentType: z.enum(["c2c", "w2", "c2h", "fulltime"]).optional(),
        isPublic: z.boolean().optional(),
      }),
    }).parse(input),
  )
  .handler(async ({ data }) => {
    try {
      const scope = await requireTeamContext()
      await assertTeamCanWrite(scope)
      await updateRequirement({
        data: {
          id: data.id,
          patch: {
            ...data.patch,
            expiresAt: data.patch.expiresAt ? new Date(data.patch.expiresAt) : undefined,
          },
        },
      })
      return { ok: true as const, message: null as string | null }
    } catch (error) {
      return { ok: false as const, message: failure(error, "Could not update this job") }
    }
  })

export const renewRequirementFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => z.object({ id: z.string().min(1) }).parse(input))
  .handler(async ({ data }) => {
    try {
      const scope = await requireTeamContext()
      await assertTeamCanWrite(scope)
      await updateRequirement({
        data: {
          id: data.id,
          patch: { expiresAt: new Date(Date.now() + 30 * 86_400_000), status: "open" },
        },
      })
      return { ok: true as const, message: null as string | null }
    } catch (error) {
      return { ok: false as const, message: failure(error, "Could not renew this job") }
    }
  })

export const recommendCandidatesFn = createServerFn({ method: "GET" })
  .validator((input: unknown) => z.object({ id: z.string().min(1) }).parse(input))
  .handler(async ({ data }) => {
    const result = await recommendCandidates({ data: { id: data.id, limit: 10 } })
    const items: RecommendedRow[] = result.map((m) => ({
      id: m.candidate.id,
      fullName: m.candidate.fullName,
      title: m.candidate.title,
      skills: m.candidate.skills,
      location: m.candidate.location,
      rateUsd: m.candidate.rateUsd,
      score: m.score,
      reasons: m.reasons,
      gaps: m.gaps,
    }))
    return { items }
  })

export const findDuplicatesFn = createServerFn({ method: "GET" })
  .validator((input: unknown) => z.object({}).default({}).parse(input ?? {}))
  .handler(async () => {
    const result = await findDuplicateJobs({ data: {} })
    const groups: DuplicateGroupRow[] = result.map((g) => ({
      representativeTitle: g.representative.title,
      score: g.score,
      matches: g.matches.map((m) => m.title),
    }))
    return { groups }
  })
