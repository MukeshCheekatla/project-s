import { createFileRoute } from '@tanstack/react-router'

import { sitemapResponse } from '@/features/public-requirements/server'

async function handle({ request }: { request: Request }) {
  return sitemapResponse(request)
}

export const Route = createFileRoute('/sitemap.xml')({
  server: {
    handlers: { GET: handle, HEAD: handle },
  },
})
