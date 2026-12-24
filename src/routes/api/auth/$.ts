import { createFileRoute } from "@tanstack/react-router"

import { auth } from "@/lib/auth"
import {
  cloudflareRateLimitAllowed,
  cloudflareRateLimitedResponse,
} from "@/lib/cloudflare-env"
import { clientIpFromHeaders } from "@/lib/rate-limit"

async function handle({ request }: { request: Request }) {
  // Signup/signin attempts get the Workers limiter when configured
  // (fail-closed in production-shaped deploys; see cloudflare-env.ts).
  // Local shapes fall through to the auth handler unchanged.
  const allowed = await cloudflareRateLimitAllowed(
    "PUBLIC_RATE_LIMITER",
    "auth:" + clientIpFromHeaders(request.headers),
  )
  if (!allowed) return cloudflareRateLimitedResponse()
  return auth.handler(request)
}

/** Better Auth handler route, backed by the existing backend in src/lib/auth.ts. */
export const Route = createFileRoute("/api/auth/$")({
  server: {
    handlers: { GET: handle, POST: handle },
  },
})
