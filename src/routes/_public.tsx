import { Outlet, createFileRoute } from "@tanstack/react-router"

import { getSession } from "@/lib/auth.functions"

import { SiteFooter } from "@/components/site-footer"
import { SiteHeader } from "@/components/site-header"

/** Public/marketing shell: shared site header + footer. Workspace pages use _app. */
export const Route = createFileRoute("/_public")({
  loader: async () => {
    const session = await getSession().catch(() => null)
    return { isAuthed: !!session?.user }
  },
  component: PublicLayout,
})

function PublicLayout() {
  const { isAuthed } = Route.useLoaderData()
  return (
    <div className="flex min-h-svh flex-col bg-background text-foreground">
      <SiteHeader isAuthed={isAuthed} />
      <main id="main-content" tabIndex={-1} className="flex-1 focus:outline-none">
        <Outlet />
      </main>
      <SiteFooter isAuthed={isAuthed} />
    </div>
  )
}
