import { z } from 'zod'

import {
  listFingerprintRecords,
  publishFingerprintRecord,
  withdrawFingerprintRecord,
} from '@/features/registry/server'

import { defineTool, id, isoDate } from './shared'

const publishFingerprintSchema = z.strictObject({
  candidateId: id(),
  clientName: z.string().trim().min(1).max(200),
  windowStart: isoDate(),
  windowEnd: isoDate(),
})

const withdrawFingerprintSchema = z.strictObject({ shareId: id() })

const listRegistrySharesSchema = z.strictObject({})

export const registryTools = [
  defineTool({
    name: 'publish_fingerprint',
    description:
      'Publish an opt-in hashed identity/client/window fingerprint. No raw PII leaves the team.',
    schema: publishFingerprintSchema,
    roles: ['bsr', 'registry_peer'],
    run: ({ scope }, input) =>
      publishFingerprintRecord(scope, {
        candidateId: input.candidateId,
        clientName: input.clientName,
        windowStart: new Date(input.windowStart),
        windowEnd: new Date(input.windowEnd),
      }),
  }),
  defineTool({
    name: 'withdraw_fingerprint',
    description: 'Use this to withdraw one published registry fingerprint so duplicate checks stop including it. History stays in provenance; use list_registry_shares to see what is published.',
    schema: withdrawFingerprintSchema,
    roles: ['bsr', 'registry_peer'],
    run: ({ scope }, input) => withdrawFingerprintRecord(scope, input.shareId),
  }),
  defineTool({
    name: 'list_registry_shares',
    description: 'List the caller team published opt-in fingerprints so they can be withdrawn.',
    schema: listRegistrySharesSchema,
    roles: ['bsr', 'registry_peer'],
    run: ({ scope }) => listFingerprintRecords(scope),
  }),
]
