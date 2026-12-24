import { z } from 'zod'

import { createClientRecord, listClientRecords } from '@/features/requirements/server'

import { defineTool } from './shared'

const createClientSchema = z.strictObject({
  name: z.string().trim().min(1).max(200),
  kind: z.enum(['client', 'vendor', 'both']),
  location: z.string().trim().max(200).optional(),
  notes: z.string().trim().max(2_000).optional(),
})

const emptySchema = z.strictObject({})

export const clientTools = [
  defineTool({
    name: 'create_client',
    description: 'Create a client or vendor directory entry for the current team. Idempotent by name.',
    schema: createClientSchema,
    roles: ['bsr', 'tr', 'operator'],
    run: ({ scope }, input) => createClientRecord(scope, input),
  }),
  defineTool({
    name: 'list_clients',
    description: 'Use this to see the caller team client/vendor directory (newest first) before recording an authorization or posting a job that names a client.',
    schema: emptySchema,
    roles: ['bsr', 'tr', 'operator'],
    run: ({ scope }) => listClientRecords(scope),
  }),
]
