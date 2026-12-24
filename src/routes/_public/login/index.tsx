import { createFileRoute } from "@tanstack/react-router"

import { LoginPage, redirectIfAuthed, returnToSearch } from "@/features/shell"

export const Route = createFileRoute("/_public/login/")({
  validateSearch: returnToSearch,
  beforeLoad: async ({ search }) => {
    await redirectIfAuthed(search.returnTo)
  },
  component: ConsultantLoginPage,
})

function ConsultantLoginPage() {
  const { returnTo } = Route.useSearch()
  return <LoginPage account="individual" mode="sign-in" returnTo={returnTo} />
}
