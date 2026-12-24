import { Link, createFileRoute } from "@tanstack/react-router"
import { ArrowLeft } from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/wrappers/button"
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty"
import {
  availabilityLabel,
  formatExperience,
  formatRate,
  locationPreferenceLine,
  workModeLabel,
} from "@/features/candidates"
import { getPublicConsultantFn } from "@/features/candidates/functions"
import { PageSurface, parseProductRole } from "@/features/shell"
import { getSession } from "@/lib/auth.functions"
import {
  getRequirementContact,
  RequirementContactBlock,
} from "@/routes/_app/-requirement-contact"

export type ConsultantViewer = {
  isAuthed: boolean
  productRole: "bsr" | "tr" | null
}

export const Route = createFileRoute("/_public/consultants/$id")({
  loader: async ({ params }) => {
    const session = await getSession().catch(() => null)
    const viewer: ConsultantViewer = {
      isAuthed: !!session?.user,
      productRole: parseProductRole(session?.user?.productRole),
    }
    const res = await getPublicConsultantFn({ data: { id: params.id } })
    return { ...res, viewer }
  },
  component: ConsultantDetail,
})

function ConsultantDetail() {
  const { row, viewer } = Route.useLoaderData()

  if (!row) {
    return (
      <div className="mx-auto flex w-full max-w-4xl flex-col gap-6 px-4 py-10 sm:px-6">
        <BackLink />
        <PageSurface label="Consultant not found">
          <Empty>
            <EmptyHeader>
              <EmptyTitle>Consultant not found</EmptyTitle>
              <EmptyDescription>
                This profile is not in the public listing. The consultant may no longer be available.
              </EmptyDescription>
            </EmptyHeader>
          </Empty>
        </PageSurface>
      </div>
    )
  }

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-6 px-4 py-10 sm:px-6">
      <BackLink />

      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex min-w-0 flex-col gap-2">
          <h1 className="text-3xl font-semibold tracking-tight text-balance break-words">{row.fullName}</h1>
          <p className="text-sm break-words text-muted-foreground">
            {row.title}
            {row.location ? " · " + row.location : ""}
          </p>
          {row.skills.length > 0 ? (
            <div className="flex flex-wrap gap-2 pt-1">
              {row.skills.map((skill) => (
                <Badge key={skill} variant="secondary" className="max-w-full whitespace-normal break-all">{skill}</Badge>
              ))}
            </div>
          ) : null}
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <Badge variant="secondary">{availabilityLabel(row.availability)}</Badge>
          <ViewerCta viewer={viewer} />
        </div>
      </div>

      <dl className="grid gap-4 border-t pt-6 sm:grid-cols-2 lg:grid-cols-3">
        {[
          ["Location", row.location ?? "—"],
          ["Location preferences", locationPreferenceLine(row)],
          ["Work mode", workModeLabel(row.workMode)],
          ["Rate", formatRate(row.rateUsd) ?? "Not published"],
          ["Experience", formatExperience(row.experienceYears) ?? "Not specified"],
          ["Work authorization", row.workAuthorization ?? "—"],
        ].map(([dt, dd]) => (
          <div key={dt} className="flex min-w-0 flex-col gap-1">
            <dt className="text-sm break-words text-muted-foreground">{dt}</dt>
            <dd className="text-sm font-medium break-words">{dd}</dd>
          </div>
        ))}
      </dl>

      <RequirementContactBlock
        contact={getRequirementContact(
          row.recruiter
            ? { name: row.recruiter.name, email: row.recruiter.email, linkedinUrl: null }
            : null,
          null,
        )}
      />
    </div>
  )
}

function BackLink() {
  return (
    <Button asChild variant="ghost" className="w-fit">
      <Link to="/all-candidates" search={{}}>
        <ArrowLeft data-icon="inline-start" />
        All consultants
      </Link>
    </Button>
  )
}

/** Anonymous visitors get auth actions; signed-in visitors browse requirements to act. */
function ViewerCta({ viewer }: { viewer: ConsultantViewer }) {
  if (viewer.isAuthed) return null
  return (
    <>
      <Button asChild className="w-full sm:w-auto">
        <Link to="/employer/login">Log in to connect</Link>
      </Button>
      <Button asChild variant="outline" className="w-full sm:w-auto">
        <Link to="/employer/signup">Create an account</Link>
      </Button>
    </>
  )
}
