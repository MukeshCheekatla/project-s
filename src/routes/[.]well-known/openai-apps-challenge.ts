import { createFileRoute } from '@tanstack/react-router'
import { openaiChallengeResponse } from '@/mcp/http-adapter'

async function handle({ request }: { request: Request }) {
  return openaiChallengeResponse(request)
}

export const Route = createFileRoute('/.well-known/openai-apps-challenge')({
  server: {
    handlers: { GET: handle, HEAD: handle },
  },
})
