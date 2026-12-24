import { createFileRoute } from '@tanstack/react-router'

import {
  cloudflareRateLimitAllowed,
  cloudflareRateLimitedResponse,
} from '@/lib/cloudflare-env'
import { clientIpFromHeaders, publicRequirementsResponse } from '@/mcp/http-adapter'

async function handle({ request }: { request: Request }) {
  // Workers Rate Limiting binding when present; the adapter's in-process
  // limiter remains the local-Node guard.
  const allowed = await cloudflareRateLimitAllowed(
    'PUBLIC_RATE_LIMITER',
    clientIpFromHeaders(request.headers),
  )
  if (!allowed) return cloudflareRateLimitedResponse()
  return publicRequirementsResponse(request)
}

export const Route = createFileRoute('/api/public/requirements')({
  server: {
    handlers: { GET: handle, HEAD: handle, POST: handle, PUT: handle, PATCH: handle, DELETE: handle },
  },
})
