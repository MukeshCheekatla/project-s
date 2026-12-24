import { z } from 'zod'

import { provenanceBundleSchema } from '@/features/provenance'
import { importProvenanceBundle, verifyBundle } from '@/features/provenance/server'

import { defineTool } from './shared'

const importBundleSchema = z.strictObject({
  bundle: provenanceBundleSchema.describe(
    'A consent/provenance bundle received from another firm (version, sourceLabel, exportedAt, records).',
  ),
  checksum: z
    .string()
    .regex(/^[a-f0-9]{64}$/)
    .optional()
    .describe('Expected SHA-256 of the bundle. The import is refused when it does not match.'),
  sourceLabel: z.string().trim().max(120).optional(),
})

const verifyBundleSchema = z.strictObject({
  bundle: z
    .unknown()
    .describe('A chain bundle (version, rootHash, events) as produced by export_team_bundle.'),
})

export const provenanceTools = [
  defineTool({
    name: 'verify_provenance_bundle',
    description:
      'Verify a chain bundle offline: every event hash, every link and the recorded root hash. Writes nothing. Use it before trusting or importing a bundle from another firm.',
    schema: verifyBundleSchema,
    roles: ['bsr', 'tr', 'operator'],
    run: (_context, input) => verifyBundle(input.bundle),
  }),
  defineTool({
    name: 'import_provenance_bundle',
    description:
      'Import a consent/provenance bundle received from another firm. Its records become consent proofs for this team, and the checksum, when supplied, must match.',
    schema: importBundleSchema,
    roles: ['bsr', 'tr'],
    run: ({ scope }, input) => importProvenanceBundle(scope, input),
  }),
]
