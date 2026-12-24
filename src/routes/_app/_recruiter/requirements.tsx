import { createFileRoute, redirect } from "@tanstack/react-router"

/**
 * Legacy bookmark: /requirements was renamed to /jobs/manage.
 *
 * Lives in the same _app/_recruiter layout as the destination, so the shell
 * auth gate runs first and an unauthenticated visitor gets the same /login
 * redirect (with returnTo) they would get from /jobs/manage. The query string
 * is carried over verbatim; the destination route owns its validation, so old
 * links with stale or partial params still land on the Jobs desk.
 */
export const Route = createFileRoute("/_app/_recruiter/requirements")({
  beforeLoad: ({ location }) => {
    throw redirect({ href: `/jobs/manage${location.searchStr}` })
  },
})
