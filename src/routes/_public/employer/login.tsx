import { createFileRoute } from "@tanstack/react-router"

import { LoginPage, redirectIfAuthed, returnToSearch } from "@/features/shell"

export const Route = createFileRoute("/_public/employer/login")({
  validateSearch: returnToSearch,
  beforeLoad: async ({ search }) => {
    await redirectIfAuthed(search.returnTo)
  },
  component: EmployerLoginPage,
})

function EmployerLoginPage() {
  const { returnTo } = Route.useSearch()
  return <LoginPage account="employer" mode="sign-in" returnTo={returnTo} />
}
