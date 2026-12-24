import { createRouter } from "@tanstack/react-router"

import { routeTree } from "./routeTree.gen"
import { RouteError, RouteNotFound } from "@/components/route-error"
import { Skeleton } from "@/components/ui/skeleton"

// Generic pending UI: no PageShell here - it needs a page title this default
// does not know, and importing the shell index would pull its server-function
// graph into the client entry. Same container rhythm + skeleton heights as
// the profile pending pattern (candidates_.$id ProfilePending).
function RoutePending() {
  return (
    <main
      className="mx-auto flex w-full max-w-7xl flex-col gap-4 p-4 pb-8 sm:p-6"
      aria-busy="true"
    >
      <p className="sr-only" role="status">
        Loading...
      </p>
      <Skeleton className="h-48 w-full" />
      <Skeleton className="h-28 w-full" />
      <Skeleton className="h-64 w-full" />
    </main>
  )
}

export function getRouter() {
  return createRouter({
    routeTree,
    scrollRestoration: true,
    defaultPreload: "intent",
    defaultPreloadStaleTime: 30_000,
    defaultPendingComponent: RoutePending,
    defaultErrorComponent: RouteError,
    defaultNotFoundComponent: RouteNotFound,
  })
}

declare module "@tanstack/react-router" {
  interface Register {
    router: ReturnType<typeof getRouter>
  }
}
