import { Link, createFileRoute } from "@tanstack/react-router"
import { UserCheck } from "lucide-react"

import { Button } from "@/components/wrappers/button"
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { listJobApplicantsFn } from "@/features/seeker/functions"
import { PageShell, PageSurface } from "@/features/shell"

export const Route = createFileRoute("/_app/applicants")({
  loader: async () => listJobApplicantsFn({ data: {} }),
  component: ApplicantsPage,
})

function ApplicantsPage() {
  const { items } = Route.useLoaderData()

  return (
    <PageShell
      title="Applicants"
      description="Consultants who applied to your public jobs with Apply now."
    >
      <PageSurface label="Applicants table">
        {items.length === 0 ? (
          <Empty>
            <EmptyHeader>
              <EmptyMedia>
                <UserCheck />
              </EmptyMedia>
              <EmptyTitle>No applicants yet</EmptyTitle>
              <EmptyDescription>
                When consultants apply to your public jobs, they show up here.
              </EmptyDescription>
            </EmptyHeader>
            <Button asChild variant="outline">
              <Link to="/my-jobs" search={{ q: "", status: "all", page: 1, pageSize: 20 }}>
                View my jobs
              </Link>
            </Button>
          </Empty>
        ) : (
          <>
            <p className="border-b px-4 py-3 text-sm text-muted-foreground">
              {items.length} {items.length === 1 ? "applicant" : "applicants"}
            </p>
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Applicant</TableHead>
                    <TableHead>Job</TableHead>
                    <TableHead>Note</TableHead>
                    <TableHead>Applied</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {items.map((item) => (
                    <TableRow key={item.id}>
                      <TableCell>
                        <span className="block font-medium">{item.applicantName}</span>
                        <span className="block text-sm text-muted-foreground">{item.applicantEmail}</span>
                      </TableCell>
                      <TableCell>
                        {item.jobSlug ? (
                          <Link
                            to="/jobs/$slug"
                            params={{ slug: item.jobSlug }}
                            className="font-medium hover:underline"
                          >
                            {item.jobTitle}
                          </Link>
                        ) : (
                          item.jobTitle
                        )}
                      </TableCell>
                      <TableCell className="max-w-xs whitespace-pre-line">
                        {item.note ?? "—"}
                      </TableCell>
                      <TableCell>
                        {new Intl.DateTimeFormat(undefined, { dateStyle: "medium" }).format(
                          new Date(item.appliedAt),
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </>
        )}
      </PageSurface>
    </PageShell>
  )
}
