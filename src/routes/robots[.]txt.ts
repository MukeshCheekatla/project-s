import { createFileRoute } from '@tanstack/react-router'

import { robotsResponse } from '@/features/public-requirements/server'

async function handle({ request }: { request: Request }) {
  return robotsResponse(request)
}

export const Route = createFileRoute('/robots.txt')({
  server: {
    handlers: { GET: handle, HEAD: handle },
  },
})
