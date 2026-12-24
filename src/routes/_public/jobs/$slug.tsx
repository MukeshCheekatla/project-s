import { useEffect, useState, type FormEvent } from "react"
import { Link, createFileRoute, useRouter } from "@tanstack/react-router"
import { useRouteMetadata } from "@/metadata/utils"
import { ArrowLeft, Check, Copy, Send, TriangleAlert, Users } from "lucide-react"

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/wrappers/button"
import { Dialog, DialogCloseButton } from "@/components/wrappers/dialog"
import { Label } from "@/components/wrappers/label"
import { Textarea } from "@/components/wrappers/textarea"
import { applyToJobFn, getJobApplyStateFn } from "@/features/seeker/functions"
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty"
import {
  PUBLIC_LIST_SEARCH,
  getPublicJobBySlugFn,
  listPublicRequirementsPageFn,
} from "@/features/public-requirements"
import {
  employmentLabel,
  formatDate,
  formatExperience,
  formatRate,
  metaLine,
  modeLabel,
} from "@/features/public-requirements"
import { toast } from "@/components/wrappers/toast"
import { PageSurface, parseProductRole } from "@/features/shell"
import { getSession } from "@/lib/auth.functions"
import {
  getRequirementContact,
  RequirementContactBlock,
} from "@/routes/_app/-requirement-contact"

type JobSeoRow = {
  title: string
  description: string | null
  location: string | null
  employmentType: string
  workMode: string | null
  rateUsd: number | null
  publishedAt: string | null
  slug: string | null
  postedByCompany?: { name: string | null } | null
}

const GENERIC_JOB_TITLE = "Job | Project S Jobs"
const GENERIC_JOB_DESCRIPTION =
  "View open jobs on Project S and sign in to submit a consultant."

const EMPLOYMENT_TYPE_JSON_LD: Record<string, string> = {
  c2c: "CONTRACT",
  w2: "FULL_TIME",
  c2h: "CONTRACT",
  fulltime: "FULL_TIME",
}

function truncateWords(value: string, max: number): string {
  const trimmed = value.replace(/\s+/g, " ").trim()
  if (trimmed.length <= max) return trimmed
  const cut = trimmed.slice(0, max)
  const lastSpace = cut.lastIndexOf(" ")
  return (lastSpace > 0 ? cut.slice(0, lastSpace) : cut).trim()
}

function plainDescriptionText(description: string | null): string {
  if (!description) return ""
  return description
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .split(/\r?\n/)
    .map((line) =>
      line
        .replace(/^\s*(?:[-*\u2022]\s+|#{1,6}\s+|>\s*)/, "")
        .replace(/\*\*([^*]+)\*\*/g, "$1")
        .replace(/__([^_]+)__/g, "$1")
        .replace(/[*_`]/g, ""),
    )
    .join(" ")
    .replace(/\s+/g, " ")
    .trim()
}

function jobCompanyName(row: JobSeoRow): string {
  return row.postedByCompany?.name?.trim() || "Company"
}

function jobMetaTitle(row: JobSeoRow): string {
  const suffix = " | Project S Jobs"
  const core = `${row.title} at ${jobCompanyName(row)}`
  return truncateWords(core, 70 - suffix.length) + suffix
}

function jobMetaDescription(row: JobSeoRow): string {
  const plain = plainDescriptionText(row.description)
  if (plain) return truncateWords(plain, 160)
  return truncateWords(
    `${row.title} at ${jobCompanyName(row)} - view the role and apply on Project S.`,
    160,
  )
}

function jobPostingJsonLd(row: JobSeoRow): Record<string, unknown> {
  const companyName = row.postedByCompany?.name?.trim() || null
  const employmentType =
    EMPLOYMENT_TYPE_JSON_LD[row.employmentType.trim().toLowerCase()]
  const description = plainDescriptionText(row.description)
  const locationParts = (row.location ?? "")
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean)
  const address =
    locationParts.length > 0
      ? {
          "@type": "PostalAddress",
          addressLocality: locationParts[0],
          ...(locationParts[1] ? { addressRegion: locationParts[1] } : {}),
        }
      : null
  return {
    "@context": "https://schema.org",
    "@type": "JobPosting",
    title: row.title,
    ...(description ? { description } : {}),
    ...(row.publishedAt ? { datePosted: row.publishedAt } : {}),
    ...(employmentType ? { employmentType } : {}),
    ...(companyName
      ? { hiringOrganization: { "@type": "Organization", name: companyName } }
      : {}),
    ...(row.workMode?.trim().toLowerCase() === "remote"
      ? { jobLocationType: "TELECOMMUTE" }
      : {}),
    ...(address ? { jobLocation: { "@type": "Place", address } } : {}),
    ...(row.rateUsd != null && row.rateUsd > 0
      ? {
          baseSalary: {
            "@type": "MonetaryAmount",
            currency: "USD",
            value: {
              "@type": "QuantitativeValue",
              value: row.rateUsd,
              unitText: "HOUR",
            },
          },
        }
      : {}),
  }
}

function jobPostingJsonLdString(row: JobSeoRow): string {
  return JSON.stringify(jobPostingJsonLd(row)).replace(/<\/script/gi, "<\\/script")
}

export type JobViewer = {
  isAuthed: boolean
  productRole: "bsr" | "tr" | null
  accountKind: "employer" | "individual" | null
  applied: boolean
  appliedCount: number
}

export const Route = createFileRoute("/_public/jobs/$slug")({
  loader: async ({ params }) => {
    const session = await getSession().catch(() => null)
    const res = await getPublicJobBySlugFn({ data: { slug: params.slug } })
    const requirementId = res.row?.id ?? null
    const applyState = requirementId
      ? await getJobApplyStateFn({ data: { requirementId } }).catch(() => ({
          accountKind: null as "employer" | "individual" | null,
          applied: false,
          appliedCount: 0,
        }))
      : { accountKind: null as "employer" | "individual" | null, applied: false, appliedCount: 0 }
    const viewer: JobViewer = {
      isAuthed: !!session?.user,
      productRole: parseProductRole(session?.user?.productRole),
      accountKind: applyState.accountKind,
      applied: applyState.applied,
      appliedCount: applyState.appliedCount,
    }
    if (res.row || !res.ok) return { ...res, suggestions: [], viewer }
    const page = await listPublicRequirementsPageFn({
      data: { ...PUBLIC_LIST_SEARCH, pageSize: 10 },
    })
    return { ...res, suggestions: page.ok ? page.items.slice(0, 6) : [], viewer }
  },
  head: ({ loaderData, params }) => {
    const row = loaderData?.row ?? null
    const canonical = "/jobs/" + (row?.slug ?? params.slug)
    const meta = useRouteMetadata("/jobs")
    const ogTags = meta.ogTags as any[]
    const faviconTags = meta.faviconTags as any[]
    if (!row) {
      return {
        meta: [
          { title: GENERIC_JOB_TITLE },
          { name: "description", content: GENERIC_JOB_DESCRIPTION },
          ...(ogTags as any[]),
          ...(faviconTags as any[]),
        ],
        links: [{ rel: "canonical", href: canonical }],
      }
    }
    const title = jobMetaTitle(row)
    const description = jobMetaDescription(row)
    return {
      meta: [
        { title },
        { name: "description", content: description },
        ...ogTags,
        ...faviconTags,
      ],
      links: [{ rel: "canonical", href: canonical }],
      scripts: [
        { type: "application/ld+json", children: jobPostingJsonLdString(row) },
      ],
    }
  },
  component: JobDetail,
})

function JobDetail() {
  const { ok, row, similar, suggestions, viewer } = Route.useLoaderData()

  if (!row) {
    return (
      <div className="mx-auto flex w-full max-w-4xl flex-col gap-6 px-4 py-10 sm:px-6">
        <BackLink />
        <PageSurface label="Job not found">
          <Empty>
            <EmptyHeader>
              <EmptyTitle>{ok ? "Job not found" : "Jobs unavailable"}</EmptyTitle>
              <EmptyDescription>
                {ok
                  ? "This job is not in the public listing. It may have closed or expired."
                  : "The public listing could not be loaded right now. Please try again shortly."}
              </EmptyDescription>
            </EmptyHeader>
          </Empty>
        </PageSurface>

        <section className="flex flex-col gap-3 border-t pt-6">
          <h2 className="text-xl font-semibold tracking-tight">Other open jobs</h2>
          {suggestions.length === 0 ? (
            <p className="text-sm text-muted-foreground">No open jobs right now. Check back soon.</p>
          ) : (
            <PageSurface label="Other open jobs">
              <ul className="flex flex-col divide-y">
                {suggestions.map((item) => (
                  <li key={item.id}>
                    <Link to="/jobs/$slug" params={{ slug: item.slug ?? item.id }} className="block px-4 py-3 transition-colors hover:bg-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
                      <span className="block font-medium">{item.title}</span>
                      <span className="block text-sm text-muted-foreground">{metaLine(item)}</span>
                      {item.skills.length > 0 ? (
                        <span className="block pt-1 text-sm text-muted-foreground">{item.skills.slice(0, 4).join(" · ")}</span>
                      ) : null}
                    </Link>
                  </li>
                ))}
              </ul>
            </PageSurface>
          )}
        </section>
      </div>
    )
  }

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-6 px-4 py-10 sm:px-6">
      <BackLink />

      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex min-w-0 flex-col gap-2">
          <h1 className="text-3xl font-semibold tracking-tight text-balance">{row.title}</h1>
          {row.postedByCompany?.name ? (
            <Link
              to="/jobs"
              search={{ ...PUBLIC_LIST_SEARCH, company: row.postedByCompany.name }}
              className="w-fit text-sm font-medium hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              {row.postedByCompany.name}
            </Link>
          ) : null}
          {row.skills.length > 0 ? (
            <div className="flex flex-wrap gap-2 pt-1">
              {row.skills.map((skill) => (
                <Badge key={skill} variant="secondary">{skill}</Badge>
              ))}
            </div>
          ) : null}
        </div>
        <div className="flex shrink-0 flex-wrap gap-2">
          <CopyLinkButton />
          <SubmitCta
            viewer={viewer}
            slug={row.slug ?? row.id}
            requirementId={row.id}
            title={row.title}
          />
        </div>
      </div>

      <dl className="grid gap-4 border-t pt-6 sm:grid-cols-2 lg:grid-cols-3">
        {[
          ["Location", row.location ?? "—"],
          ["Contract", employmentLabel(row.employmentType)],
          ["Work mode", modeLabel(row.workMode) ?? "—"],
          ["Rate", formatRate(row) ?? "Not published"],
          ["Experience", formatExperience(row) ?? "Not specified"],
          ["Visa / work authorization", row.workAuthorization ?? "Not specified"],
          ["Published", formatDate(row.publishedAt) ?? "—"],
          ["Expires", formatDate(row.expiresAt) ?? "—"],
          ["Applicants", viewer.appliedCount > 0 ? String(viewer.appliedCount) : "—"],
        ].map(([dt, dd]) => (
          <div key={dt} className="flex flex-col gap-1">
            <dt className="text-sm text-muted-foreground">{dt}</dt>
            <dd className="text-sm font-medium">{dd}</dd>
          </div>
        ))}
      </dl>

      <ShareRow title={row.title} />

      <section className="flex flex-col gap-2 border-t pt-6">
        <h2 className="text-xl font-semibold tracking-tight">About this role</h2>
        {row.description ? (
          <p className="text-sm leading-relaxed text-pretty whitespace-pre-line">{row.description}</p>
        ) : (
          <p className="text-sm text-muted-foreground">No description was published for this job.</p>
        )}
      </section>

      <section className="flex flex-col gap-3 border-t pt-6">
        <h2 className="text-xl font-semibold tracking-tight">Similar jobs</h2>
        {similar.length === 0 ? (
          <p className="text-sm text-muted-foreground">No similar public jobs right now.</p>
        ) : (
          <PageSurface label="Similar jobs">
            <ul className="flex flex-col divide-y">
              {similar.slice(0, 6).map((item) => (
                <li key={item.id}>
                  <Link to="/jobs/$slug" params={{ slug: item.slug ?? item.id }} className="block px-4 py-3 transition-colors hover:bg-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
                    <span className="block font-medium">{item.title}</span>
                    <span className="block text-sm text-muted-foreground">{metaLine(item)}</span>
                    {item.skills.length > 0 ? (
                      <span className="block pt-1 text-sm text-muted-foreground">{item.skills.slice(0, 4).join(" · ")}</span>
                    ) : null}
                  </Link>
                </li>
              ))}
            </ul>
            <div className="border-t px-4 py-3">
              <Link to="/jobs" search={PUBLIC_LIST_SEARCH} className="text-sm font-medium hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
                Browse all jobs
              </Link>
            </div>
          </PageSurface>
        )}
      </section>

      <RequirementContactBlock
        contact={getRequirementContact(row.postedBy, row.postedByCompany)}
      />

    </div>
  )
}

function BackLink() {
  return (
    <Button asChild variant="ghost" className="w-fit">
      <Link to="/jobs" search={PUBLIC_LIST_SEARCH}>
        <ArrowLeft data-icon="inline-start" />
        All jobs
      </Link>
    </Button>
  )
}

function ShareRow({ title }: { title: string }) {
  const [url, setUrl] = useState("")
  useEffect(() => {
    setUrl(window.location.href)
  }, [])
  if (!url) return null
  const text = encodeURIComponent(title)
  const href = encodeURIComponent(url)
  const links = [
    ["LinkedIn", "https://www.linkedin.com/sharing/share-offsite/?url=" + href],
    ["X", "https://twitter.com/intent/tweet?url=" + href + "&text=" + text],
    ["WhatsApp", "https://wa.me/?text=" + text + "%20" + href],
    ["Telegram", "https://t.me/share/url?url=" + href + "&text=" + text],
    ["Email", "mailto:?subject=" + text + "&body=" + href],
  ] as const
  return (
    <div className="flex flex-wrap items-center gap-2 border-t pt-6">
      <span className="text-sm text-muted-foreground">Share this job</span>
      {links.map(([label, shareUrl]) => (
        <Button key={label} asChild variant="outline" size="sm">
          <a href={shareUrl} target="_blank" rel="noreferrer">
            {label}
          </a>
        </Button>
      ))}
    </div>
  )
}

function CopyLinkButton() {
  async function copy() {
    try {
      await navigator.clipboard.writeText(window.location.href)
      toast.success("Job link copied")
    } catch {
      toast.error("Could not copy the link")
    }
  }
  return (
    <Button type="button" variant="outline" onClick={() => void copy()}>
      <Copy data-icon="inline-start" />
      Copy link
    </Button>
  )
}

/**
 * The action depends on the account: individuals apply now, employer
 * members submit a consultant, and visitors get both sign-in doors.
 */
function SubmitCta({
  viewer,
  slug,
  requirementId,
  title,
}: {
  viewer: JobViewer
  slug: string
  requirementId: string
  title: string
}) {
  const returnTo = "/jobs/" + slug
  if (viewer.accountKind === "individual") {
    return <ApplyNow jobId={requirementId} jobTitle={title} applied={viewer.applied} />
  }
  if (!viewer.isAuthed) {
    return (
      <div className="flex shrink-0 flex-wrap gap-2">
        <Button asChild>
          <Link to="/login" search={{ returnTo }}>
            <Send data-icon="inline-start" />
            Apply now
          </Link>
        </Button>
        <Button asChild variant="outline">
          <Link to="/employer/login" search={{ returnTo }}>
            <Users data-icon="inline-start" />
            Submit a consultant
          </Link>
        </Button>
      </div>
    )
  }
  return (
    <Button asChild className="shrink-0">
      <Link
        to="/my-candidates"
        search={{ q: "", availability: "available", page: 1, pageSize: 20, sort: "position.asc" }}
      >
        <Send data-icon="inline-start" />
        Submit a consultant
      </Link>
    </Button>
  )
}

/** Apply now for a signed-in individual: one click, optional note, no duplicate. */
function ApplyNow({
  jobId,
  jobTitle,
  applied,
}: {
  jobId: string
  jobTitle: string
  applied: boolean
}) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [note, setNote] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)

  if (applied) {
    return (
      <Button type="button" variant="secondary" disabled>
        <Check data-icon="inline-start" />
        Applied
      </Button>
    )
  }

  async function handleApply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError(null)
    setPending(true)
    try {
      await applyToJobFn({ data: { requirementId: jobId, note } })
      toast.success("Application sent")
      setOpen(false)
      setNote("")
      await router.invalidate()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not apply right now")
    } finally {
      setPending(false)
    }
  }

  return (
    <>
      <Button type="button" className="shrink-0" onClick={() => setOpen(true)}>
        <Send data-icon="inline-start" />
        Apply now
      </Button>
      <Dialog
        open={open}
        onOpenChange={setOpen}
        title="Apply to this job"
        description={jobTitle}
      >
        <form onSubmit={(event) => void handleApply(event)} className="flex flex-col gap-4">
          <div className="flex flex-col gap-1">
            <Label htmlFor="job-apply-note">Note for the employer (optional)</Label>
            <Textarea
              id="job-apply-note"
              rows={4}
              maxLength={2000}
              value={note}
              onChange={(event) => setNote(event.target.value)}
              placeholder="Share your availability or relevant experience."
            />
          </div>
          {error ? (
            <Alert variant="destructive">
              <TriangleAlert />
              <AlertTitle>Could not apply</AlertTitle>
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          ) : null}
          <div className="flex flex-wrap justify-end gap-2">
            <DialogCloseButton>Cancel</DialogCloseButton>
            <Button type="submit" disabled={pending}>
              {pending ? "Applying…" : "Apply now"}
            </Button>
          </div>
        </form>
      </Dialog>
    </>
  )
}
