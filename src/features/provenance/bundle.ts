import { z } from 'zod'

import { consentScopeSchema } from '@/contracts/consent-scope'

export const provenanceRecordSchema = z.object({
  identityKey: z.string().min(1),
  clientName: z.string().min(1),
  requirementKey: z.string().nullable().optional(),
  rateUsd: z.number().int().nonnegative().nullable().optional(),
  scope: consentScopeSchema,
  validFrom: z.string().datetime(),
  validUntil: z.string().datetime().nullable(),
  revokedAt: z.string().datetime().nullable(),
  rtrNote: z.string().max(500).nullable().optional(),
  createdAt: z.string().datetime(),
})

export const provenanceBundleSchema = z.object({
  version: z.literal(1),
  sourceLabel: z.string().min(1).max(120),
  exportedAt: z.string().datetime(),
  records: z.array(provenanceRecordSchema).max(1000),
})

export type ProvenanceRecord = z.infer<typeof provenanceRecordSchema>
export type ProvenanceBundle = z.infer<typeof provenanceBundleSchema>

export function parseBundle(input: unknown): ProvenanceBundle {
  return provenanceBundleSchema.parse(input)
}

function sortedKeys(value: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.keys(value).sort().map((key) => [key, value[key]]))
}

/** Stable wire format: key order and record order do not change the checksum. */
export function canonicalizeBundle(bundle: ProvenanceBundle): string {
  const records = [...bundle.records]
    .sort((a, b) =>
      [a.identityKey, a.createdAt, a.clientName].join('|').localeCompare([b.identityKey, b.createdAt, b.clientName].join('|')),
    )
    .map((record) => sortedKeys(record as unknown as Record<string, unknown>))
  const envelope = sortedKeys({
    version: bundle.version,
    sourceLabel: bundle.sourceLabel,
    exportedAt: bundle.exportedAt,
    records,
  })
  return JSON.stringify(envelope)
}

export async function bundleChecksum(bundle: ProvenanceBundle): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(canonicalizeBundle(bundle)))
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('')
}
