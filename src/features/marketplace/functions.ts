import { createServerFn } from "@tanstack/react-start"
import { assertTeamCanWrite } from '@/features/billing/server'
import { z } from "zod"

import { requireTeamContext } from "@/features/teams/context"

import { findRequirementsForConsultant, submitToOpenRequirement } from "./service"
import { marketplaceErrorCode, marketplaceErrorMessage, toPublicMatch } from "./projection"

const findMatchesSchema = z
  .object({
    candidateId: z.string().min(1),
    q: z.string().trim().max(200).default(""),
    limit: z.number().int().min(1).max(50).default(20),
  })
  .strict()

const submitOpenSchema = z
  .object({
    candidateId: z.string().min(1),
    requirementId: z.string().min(1),
    rateUsd: z.number().int().positive().nullish(),
    note: z.string().trim().max(2000).optional(),
    holdOverrideReason: z.string().trim().min(1).max(500).optional(),
  })
  .strict()

/**
 * Rank other teams' open requirements for one of the caller's consultants.
 * Team comes from the session; the browser sends no tenancy or company field.
 */
export const findOpenMatchesFn = createServerFn({ method: "GET" })
  .validator((input: unknown) => findMatchesSchema.parse(input))
  .handler(async ({ data }) => {
    const context = await requireTeamContext()
    const rows = await findRequirementsForConsultant(context, {
      candidateId: data.candidateId,
      q: data.q,
      limit: data.limit,
    })
    return rows.map(toPublicMatch)
  })

/**
 * Submit to another team's open requirement. Consent, rate and hold checks
 * stay in the service; failures come back as a code plus fixed copy, never
 * the service message (which can name the client).
 */
export const submitToOpenRequirementFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => submitOpenSchema.parse(input))
  .handler(async ({ data }) => {
    const context = await requireTeamContext()
    await assertTeamCanWrite(context)
    try {
      const created = await submitToOpenRequirement(context, data)
      return { ok: true as const, submissionId: created.id }
    } catch (error) {
      return {
        ok: false as const,
        code: marketplaceErrorCode(error),
        message: marketplaceErrorMessage(error),
      }
    }
  })
