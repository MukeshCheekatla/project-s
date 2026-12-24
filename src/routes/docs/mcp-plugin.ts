import { createFileRoute } from '@tanstack/react-router'
import { pluginDocsResponse } from '@/mcp/http-adapter'

async function handle({ request }: { request: Request }) {
  return pluginDocsResponse(request)
}

export const Route = createFileRoute('/docs/mcp-plugin')({
  server: {
    handlers: { GET: handle, HEAD: handle, POST: handle, PUT: handle, PATCH: handle, DELETE: handle, OPTIONS: handle },
  },
})
