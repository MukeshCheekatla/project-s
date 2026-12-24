import { createFileRoute } from '@tanstack/react-router'

import { handlePolarWebhook } from '@/features/billing/server'

/** Polar webhook receiver. Public by design: signature verification authenticates deliveries. */
export const Route = createFileRoute('/api/billing/webhook')({
  server: {
    handlers: {
      POST: async ({ request }: { request: Request }) => handlePolarWebhook(request),
    },
  },
})
