import { z } from 'zod'

import {
  exportClientSubmissions,
  setClientExportTemplateRecord,
  type ClientExportColumn,
} from '@/features/exports/server'

import { defineTool, id } from './shared'

const clientExportTemplateSchema = z.strictObject({
  clientId: id(),
  columns: z
    .array(
      z.enum([
        'candidateName',
        'technology',
        'recipient',
        'rateUsd',
        'location',
        'vendorCompany',
        'implementationPartner',
        'clientName',
        'status',
        'submittedAt',
        'feedback',
        'note',
      ]),
    )
    .min(1),
})

const exportClientSubmissionsSchema = z.strictObject({
  clientId: id(),
  limit: z.number().int().min(1).max(1_000).optional(),
})

export const exportTools = [
  defineTool({
    name: 'set_client_export_template',
    description: 'Use this to save the ordered client export columns for one client so export_client_submissions projects exactly those fields.',
    schema: clientExportTemplateSchema,
    roles: ['bsr', 'operator'],
    run: ({ scope }, input) =>
      setClientExportTemplateRecord(scope, {
        clientId: input.clientId,
        columns: input.columns as ClientExportColumn[],
      }),
  }),
  defineTool({
    name: 'export_client_submissions',
    description:
      'Use this to project submissions for one client through its saved export columns (a client-facing spreadsheet). For provenance bundles use export_provenance (one subject) or export_team_bundle (whole team) instead.',
    schema: exportClientSubmissionsSchema,
    roles: ['bsr', 'operator'],
    run: ({ scope }, input) =>
      exportClientSubmissions(scope, { clientId: input.clientId, limit: input.limit }),
  }),
]
