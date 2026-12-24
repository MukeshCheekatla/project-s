import { createFileRoute } from '@tanstack/react-router'

import {
  cloudflareRateLimitAllowed,
  cloudflareRateLimitedResponse,
} from '@/lib/cloudflare-env'
import { clientIpFromHeaders, publicRequirementsResponse } from '@/mcp/http-adapter'

async function handle({ request }: { request: Request }) {
  // Alias of /api/public/requirements (Jobs naming); same handler + limits.
  const allowed = await cloudflareRateLimitAllowed(
    'PUBLIC_RATE_LIMITER',
    clientIpFromHeaders(request.headers),
  )
  if (!allowed) return cloudflareRateLimitedResponse()
  return publicRequirementsResponse(request)
}

export const Route = createFileRoute('/api/public/jobs')({
  server: {
    handlers: { GET: handle, HEAD: handle, POST: handle, PUT: handle, PATCH: handle, DELETE: handle },
  },
})
