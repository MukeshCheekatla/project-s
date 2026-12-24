import { createFileRoute } from '@tanstack/react-router'

import {
  cloudflareRateLimitAllowed,
  cloudflareRateLimitedResponse,
} from '@/lib/cloudflare-env'
import { clientIpFromHeaders, handleMcpHttpRequest } from '@/mcp/http-adapter'

async function handle({ request }: { request: Request }) {
  // Workers Rate Limiting binding when present; the adapter's in-process
  // limiter (120/min) remains the local-Node guard.
  const allowed = await cloudflareRateLimitAllowed(
    'MCP_RATE_LIMITER',
    clientIpFromHeaders(request.headers),
  )
  if (!allowed) return cloudflareRateLimitedResponse()
  return handleMcpHttpRequest(request)
}

export const Route = createFileRoute('/mcp')({
  server: {
    handlers: { GET: handle, POST: handle, DELETE: handle, PUT: handle, PATCH: handle, HEAD: handle, OPTIONS: handle },
  },
})
