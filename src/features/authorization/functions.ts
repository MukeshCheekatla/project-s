import { createServerFn } from "@tanstack/react-start"
import { z } from "zod"

import { assertTeamCanWrite } from "@/features/billing/server"
import { requireTeamContext } from "@/features/teams/context"
import { listExpiringAuthorizationRecords, recordAuthorizationRecord } from "./service"

/**
 * Web adapter for recording a commercial submission authorization.
 * Team and actor come from the session; validFrom is now (the business
 * time of consent given through this UI).
 */
export const recordAuthorization = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z
      .object({
        candidateId: z.string().min(1),
        clientName: z.string().trim().min(1).max(200),
        rateUsd: z.number().int().positive(),
        scope: z.enum(["representation", "submission"]).default("submission"),
        validUntil: z.coerce.date().nullable().optional(),
      })
      .parse(input),
  )
  .handler(async ({ data }) => {
    try {
      const scope = await requireTeamContext()
      await assertTeamCanWrite(scope)
      await recordAuthorizationRecord(scope, {
        candidateId: data.candidateId,
        clientName: data.clientName,
        rateUsd: data.rateUsd,
        scope: data.scope,
        validFrom: new Date(),
        validUntil: data.validUntil ?? null,
      })
      return { ok: true as const, message: null as string | null }
    } catch (error) {
      return {
        ok: false as const,
        message: error instanceof Error ? error.message : "Could not record authorization",
      }
    }
  })

export const listExpiringAuthorizations = createServerFn({ method: "GET" })
  .validator((input: unknown) =>
    z
      .object({
        candidateId: z.string().min(1).optional(),
        withinDays: z.number().int().min(0).max(365).default(30),
      })
      .parse(input ?? {}),
  )
  .handler(async ({ data }) => {
    const scope = await requireTeamContext()
    return listExpiringAuthorizationRecords(scope, data)
  })

