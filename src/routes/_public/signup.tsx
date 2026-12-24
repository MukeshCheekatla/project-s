import { createFileRoute, redirect } from "@tanstack/react-router"

import { returnToSearch } from "@/features/shell"

/** Old employer signup URL: keep bookmarks working and open the new page. */
export const Route = createFileRoute("/_public/signup")({
  validateSearch: returnToSearch,
  beforeLoad: ({ search }) => {
    throw redirect({ to: "/employer/signup", search: search.returnTo ? { returnTo: search.returnTo } : {} })
  },
  component: () => null,
})
