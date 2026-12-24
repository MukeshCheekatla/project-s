import { Outlet, createFileRoute } from "@tanstack/react-router"

/**
 * Hiring area of the one Employer workspace: jobs and responses.
 * A pathless group, so the URLs stay /jobs/manage and /my-jobs
 * (Jobs is the only route noun; the canonical public surface is /jobs).
 */
export const Route = createFileRoute("/_app/_recruiter")({
  component: RecruiterLayout,
})

function RecruiterLayout() {
  return <Outlet />
}
