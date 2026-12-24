import { createFileRoute } from '@tanstack/react-router'
import { protectedResourceResponse } from '@/mcp/http-adapter'

async function handle({ request }: { request: Request }) {
  return protectedResourceResponse(request)
}

export const Route = createFileRoute('/.well-known/oauth-protected-resource/mcp')({
  server: {
    handlers: { GET: handle, HEAD: handle },
  },
})
