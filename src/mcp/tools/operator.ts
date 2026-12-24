import { z } from 'zod'

import {
  exportTeamBundleRecord,
  integrityReport,
  listLegalHoldRecords,
  listRetentionPolicyRecords,
  placeLegalHoldRecord,
  releaseLegalHoldRecord,
  retentionReport,
  setRetentionPolicyRecord,
} from '@/features/operations/server'
import { exportProvenanceBundle, verifyChain } from '@/features/provenance/server'
import { listTeamsForUser } from '@/features/teams/server'

import { defineTool, id, roleSets } from './shared'

const emptySchema = z.strictObject({})

const legalHoldSchema = z.strictObject({
  subjectType: z.string().trim().min(1).max(60),
  subjectId: id(),
  reason: z.string().trim().min(1).max(2_000),
})

const releaseLegalHoldSchema = z.strictObject({ holdId: id() })

const retentionPolicySchema = z.strictObject({
  eventType: z.string().trim().min(1).max(120),
  retainDays: z.number().int().min(0).max(36_500),
  action: z.enum(['archive', 'anonymize', 'delete']).optional(),
})

const exportTeamBundleSchema = z.strictObject({
  subjectType: z.string().trim().max(60).optional(),
  subjectId: id().optional(),
})

export const operatorTools = [
  defineTool({
    name: 'health',
    description: 'Use this (operator) for a liveness check including database reachability when a connection fails. For caller identity use whoami instead.',
    schema: emptySchema,
    roles: roleSets.operator,
    run: async ({ scope }) => {
      const teams = await listTeamsForUser(scope.userId)
      return { status: 'ok', teams: teams.length, at: new Date().toISOString() }
    },
  }),
  defineTool({
    name: 'backup_manifest',
    description: 'Produce a checksummed backup manifest of provenance records.',
    schema: emptySchema,
    roles: roleSets.operator,
    run: async ({ scope }) => {
      const { bundle, checksum } = await exportProvenanceBundle(scope, {
        sourceLabel: 'operator-backup-manifest',
      })
      return { kind: 'backup_manifest', checksum, records: bundle.records.length }
    },
  }),
  defineTool({
    name: 'verify_chain_all',
    description: 'Verify the hash chain of every provenance event for the caller team.',
    schema: emptySchema,
    roles: roleSets.operator,
    run: ({ scope }) => verifyChain(scope),
  }),
  defineTool({
    name: 'verify_integrity',
    description:
      'Report chain validity, event volume, legal holds, retention rules and registry shares.',
    schema: emptySchema,
    roles: roleSets.operator,
    run: ({ scope }) => integrityReport(scope),
  }),
  defineTool({
    name: 'place_legal_hold',
    description: 'Use this (operator) to place a legal hold that blocks retention for one subject during disputes or audits. A hold always wins over retention.',
    schema: legalHoldSchema,
    roles: roleSets.operator,
    run: ({ scope }, input) => placeLegalHoldRecord(scope, input),
  }),
  defineTool({
    name: 'release_legal_hold',
    description: 'Use this (operator) to release an active legal hold by id when the matter is resolved. The hold and release stay in provenance history.',
    schema: releaseLegalHoldSchema,
    roles: roleSets.operator,
    run: ({ scope }, input) => releaseLegalHoldRecord(scope, input.holdId),
  }),
  defineTool({
    name: 'set_retention',
    description:
      'Set the retention rule for one event family. Read-only; provenance is never deleted here.',
    schema: retentionPolicySchema,
    roles: roleSets.operator,
    run: ({ scope }, input) => setRetentionPolicyRecord(scope, input),
  }),
  defineTool({
    name: 'retention_report',
    description: 'List event families past their retention window, excluding active legal holds.',
    schema: emptySchema,
    roles: roleSets.operator,
    run: ({ scope }) => retentionReport(scope),
  }),
  defineTool({
    name: 'export_team_bundle',
    description:
      'Export a portable, root-hashed provenance bundle for the whole caller team. For one subject use export_provenance; for a client submissions spreadsheet use export_client_submissions instead.',
    schema: exportTeamBundleSchema,
    roles: roleSets.operator,
    run: ({ scope }, input) => exportTeamBundleRecord(scope, input),
  }),
  defineTool({
    name: 'list_legal_holds',
    description: 'Use this (operator) to list active and released legal holds for the caller team before retention actions.',
    schema: emptySchema,
    roles: roleSets.operator,
    run: ({ scope }) => listLegalHoldRecords(scope),
  }),
  defineTool({
    name: 'list_retention',
    description: 'Use this (operator) to list team retention rules. Use retention_report to see which event families are past window, and set_retention to change rules.',
    schema: emptySchema,
    roles: roleSets.operator,
    run: ({ scope }) => listRetentionPolicyRecords(scope),
  }),
]
