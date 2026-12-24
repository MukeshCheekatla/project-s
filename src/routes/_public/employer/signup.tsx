import { createFileRoute } from "@tanstack/react-router"

import { LoginPage, redirectIfAuthed, returnToSearch } from "@/features/shell"

export const Route = createFileRoute("/_public/employer/signup")({
  validateSearch: returnToSearch,
  beforeLoad: async ({ search }) => {
    await redirectIfAuthed(search.returnTo)
  },
  component: EmployerSignupPage,
})

function EmployerSignupPage() {
  const { returnTo } = Route.useSearch()
  return <LoginPage account="employer" mode="sign-up" returnTo={returnTo} />
}
