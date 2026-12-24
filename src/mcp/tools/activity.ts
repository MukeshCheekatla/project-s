import { z } from 'zod'

import { listActivity } from '@/features/activity/server'

import { defineTool, id, pageLimit, pageOffset } from './shared'

const listActivitySchema = z.strictObject({
  candidateId: id().optional(),
  submissionId: id().optional(),
  requirementId: id().optional(),
  limit: pageLimit(),
  offset: pageOffset(),
})

export const activityTools = [
  defineTool({
    name: 'list_activity',
    description: 'Read the recent team activity feed, optionally for one consultant, submission or job.',
    schema: listActivitySchema,
    roles: ['bsr', 'tr', 'operator'],
    run: ({ scope }, input) => listActivity(scope, input),
  }),
]
