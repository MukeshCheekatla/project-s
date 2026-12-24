import { createFileRoute } from '@tanstack/react-router'

import { handleEmailIngestRequest } from '@/features/requirements/server'

/** Inbound-email intake receiver. Public by design: the emailed per-team token selects the tenant and the shared ingest secret authenticates the mail bridge. */
export const Route = createFileRoute('/api/email-ingest')({
  server: {
    handlers: {
      POST: async ({ request }: { request: Request }) => handleEmailIngestRequest(request),
    },
  },
})
