import { useState, type ReactNode } from 'react'
import { createFileRoute, useRouter } from '@tanstack/react-router'
import {
  ArrowLeft,
  Building2,
  CalendarClock,
  ClipboardList,
  Contact,
  Copy,
  FileText,
  Mail,
  Sparkles,
  UserRound,
  type LucideIcon,
} from 'lucide-react'

import { Badge } from '@/components/ui/badge'
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@/components/ui/empty'
import { Skeleton } from '@/components/ui/skeleton'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { Button } from '@/components/wrappers/button'
import { toast } from '@/components/wrappers/toast'
import {
  availabilityLabel,
  benchCustomFieldRows,
  consultantDisplayName,
  formatExperience,
  formatProfileDate,
  formatRate,
  humanizeStatus,
  interviewRoundLabel,
  linkedinNameMismatch,
  locationPreferenceLine,
  workModeLabel,
} from '@/features/candidates'
import {
  createConsultantClaimLink,
  getCandidateProfile,
  setConsultantPublicVisibility,
} from '@/features/candidates/functions'
import { PageShell, PageSurface } from '@/features/shell'
import { getTeamContext } from '@/features/teams/functions'

const NOT_ON_FILE = 'Not on file'

export const Route = createFileRoute('/_app/_bench/candidates_/$id')({
  loader: async ({ params }) => {
    const [profile, context] = await Promise.all([
      getCandidateProfile({ data: { id: params.id } }),
      // Role only gates the publish toggle UI (the server enforces it too);
      // fail closed to non-admin if the context cannot be loaded.
      getTeamContext().catch(() => null),
    ])
    return { profile, role: context?.role ?? null }
  },
  pendingComponent: ProfilePending,
  component: CandidateProfilePage,
})

function CandidateProfilePage() {
  const { profile: result, role } = Route.useLoaderData()
  const router = useRouter()
  const [visibilityPending, setVisibilityPending] = useState(false)
  const [claimPending, setClaimPending] = useState(false)
  const [claimLink, setClaimLink] = useState<{ token: string; expiresAt: string; sent: boolean; url: string } | null>(null)

  function goBack() {
    if (router.history.canGoBack()) {
      router.history.back()
      return
    }
    void router.navigate({
      to: '/my-candidates',
      search: { q: '', availability: 'all', page: 1, pageSize: 20, sort: 'position.asc' },
    })
  }

  if (result.status === 'not-found') {
    return (
      <PageShell
        title="Consultant profile"
        description="This consultant is not on your team's bench."
      >
        <PageSurface label="Consultant not found">
          <Empty>
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <UserRound />
              </EmptyMedia>
              <EmptyTitle>Consultant not found</EmptyTitle>
              <EmptyDescription>
                The profile does not exist or belongs to another team. Go back to the list you
                came from.
              </EmptyDescription>
            </EmptyHeader>
          </Empty>
        </PageSurface>
        <div>
          <Button type="button" variant="outline" onClick={goBack}>
            <ArrowLeft data-icon="inline-start" />
            Back
          </Button>
        </div>
      </PageShell>
    )
  }

  const { candidate, bench, versions, currentResumeText, submissions, interviews } = result
  const customFieldRows = benchCustomFieldRows(bench?.fields ?? [], candidate.customFields)
  const isPublic = candidate.publicVisibleAt !== null
  const isAdmin = role === 'owner' || role === 'admin'

  async function togglePublicVisibility() {
    setVisibilityPending(true)
    try {
      await setConsultantPublicVisibility({ data: { id: candidate.id, visible: !isPublic } })
      toast.success(isPublic ? 'Consultant unpublished' : 'Consultant published to the public marketplace')
      await router.invalidate()
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not update public visibility')
    } finally {
      setVisibilityPending(false)
    }
  }

  async function handleCreateClaimLink() {
    setClaimPending(true)
    try {
      const result = await createConsultantClaimLink({ data: { candidateId: candidate.id } })
      setClaimLink({ ...result, url: window.location.origin + '/claim?token=' + result.token })
      toast.success(result.sent ? 'Claim link emailed to consultant' : 'Claim link created — copy it below')
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not create a claim link')
    } finally {
      setClaimPending(false)
    }
  }

  function copyClaimLink() {
    if (!claimLink) return
    void navigator.clipboard
      .writeText(claimLink.url)
      .then(() => toast.success('Claim link copied'))
      .catch(() => toast.error('Could not copy the claim link'))
  }
  return (
    <PageShell
      title={consultantDisplayName(candidate)}
      description={
        <span className="flex flex-wrap items-center gap-x-3 gap-y-1 break-words">
          <span>{candidate.title}</span>
          <span aria-hidden>·</span>
          <span>{candidate.location ?? 'Location not on file'}</span>
        </span>
      }
      actions={
        <>
          <Badge variant="secondary">{availabilityLabel(candidate.availability)}</Badge>
          <Button type="button" variant="outline" onClick={goBack}>
            <ArrowLeft data-icon="inline-start" />
            Back
          </Button>
        </>
      }
    >
      <div className="grid gap-4 lg:grid-cols-3">
        <div className="flex min-w-0 flex-col gap-4 lg:col-span-2">
          <Section title="Profile" icon={UserRound}>
            <dl className="grid gap-4 p-4 sm:grid-cols-2">
              <Fact label="Experience" value={formatExperience(candidate.experienceYears) ?? NOT_ON_FILE} />
              <Fact label="Rate" value={formatRate(candidate.rateUsd) ?? NOT_ON_FILE} />
              <Fact label="Work authorization" value={candidate.workAuthorization ?? NOT_ON_FILE} />
              <Fact label="Staffing company" value={candidate.companyName ?? NOT_ON_FILE} />
              <Fact label="Work mode" value={workModeLabel(candidate.workMode)} />
              <Fact label="Location" value={candidate.location ?? NOT_ON_FILE} />
              <Fact label="Location preferences" value={locationPreferenceLine(candidate)} />
              <Fact label="Profile version" value={'v' + candidate.version} />
            </dl>
          </Section>

          <Section title="Skills" icon={Sparkles} count={candidate.skills.length}>
            {candidate.skills.length === 0 ? (
              <p className="p-4 text-sm text-muted-foreground">No skills recorded yet.</p>
            ) : (
              <div className="flex flex-wrap gap-2 p-4">
                {candidate.skills.map((skill) => (
                  <Badge key={skill} variant="secondary" className="max-w-full whitespace-normal break-all">
                    {skill}
                  </Badge>
                ))}
              </div>
            )}
          </Section>

          <Section title="Submissions" icon={ClipboardList} count={submissions.length}>
            {submissions.length === 0 ? (
              <Empty>
                <EmptyHeader>
                  <EmptyTitle>No submissions yet</EmptyTitle>
                  <EmptyDescription>
                    Submissions for this consultant will appear here as soon as they are sent.
                  </EmptyDescription>
                </EmptyHeader>
              </Empty>
            ) : (
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Job</TableHead>
                      <TableHead>Vendor</TableHead>
                      <TableHead>Date</TableHead>
                      <TableHead>Status</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {submissions.map((submission) => (
                      <TableRow key={submission.id}>
                        <TableCell>
                          <div className="flex flex-col">
                            <span className="font-medium">
                              {submission.requirementTitle ?? 'No linked job'}
                            </span>
                            {submission.requirementClientName ? (
                              <span className="text-sm text-muted-foreground">
                                {submission.requirementClientName}
                              </span>
                            ) : null}
                          </div>
                        </TableCell>
                        <TableCell>
                          <div className="flex flex-col">
                            <span>{submission.vendorCompany ?? submission.recipient}</span>
                            {submission.clientName ? (
                              <span className="text-sm text-muted-foreground">
                                {submission.clientName}
                              </span>
                            ) : null}
                          </div>
                        </TableCell>
                        <TableCell>{formatProfileDate(submission.submittedAt) ?? '—'}</TableCell>
                        <TableCell>
                          <Badge variant="secondary">{humanizeStatus(submission.status)}</Badge>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </Section>

          <Section title="Interview rounds" icon={CalendarClock} count={interviews.length}>
            {interviews.length === 0 ? (
              <Empty>
                <EmptyHeader>
                  <EmptyTitle>No interview rounds yet</EmptyTitle>
                  <EmptyDescription>
                    Rounds scheduled for this consultant will appear here.
                  </EmptyDescription>
                </EmptyHeader>
              </Empty>
            ) : (
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Date</TableHead>
                      <TableHead>Round</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead>Company</TableHead>
                      <TableHead>Technology</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {interviews.map((interview) => (
                      <TableRow key={interview.id}>
                        <TableCell>{formatProfileDate(interview.scheduledAt) ?? '—'}</TableCell>
                        <TableCell>{interviewRoundLabel(interview.round)}</TableCell>
                        <TableCell>
                          <Badge variant="secondary">{humanizeStatus(interview.status)}</Badge>
                        </TableCell>
                        <TableCell>
                          {interview.clientName ?? interview.vendorCompany ?? '—'}
                        </TableCell>
                        <TableCell>{interview.technology ?? '—'}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </Section>
        </div>

        <div className="flex min-w-0 flex-col gap-4">
          <Section title="Contact" icon={Mail}>
            {/* Internal team page only: private consultant contact facts (email, phone, LinkedIn) are shown here, never on public pages. */}
            {candidate.email || candidate.phone || candidate.linkedinUrl ? (
              <div className="flex flex-col gap-2 p-4">
                <dl className="grid gap-4">
                  {candidate.email ? (
                    <Fact
                      label="Email"
                      value={
                        <a
                          href={'mailto:' + candidate.email}
                          className="break-all text-primary underline underline-offset-4"
                        >
                          {candidate.email}
                        </a>
                      }
                    />
                  ) : null}
                  {candidate.phone ? (
                    <Fact
                      label="Phone"
                      value={
                        <a
                          href={'tel:' + candidate.phone}
                          className="break-all text-primary underline underline-offset-4"
                        >
                          {candidate.phone}
                        </a>
                      }
                    />
                  ) : null}
                  {candidate.linkedinUrl ? (
                    <Fact
                      label="LinkedIn"
                      value={
                        <a
                          href={candidate.linkedinUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="break-all text-primary underline underline-offset-4"
                        >
                          {candidate.linkedinUrl}
                        </a>
                      }
                    />
                  ) : null}
                </dl>
                {linkedinNameMismatch(consultantDisplayName(candidate), candidate.linkedinUrl) ? (
                  <p className="text-sm text-destructive">
                    LinkedIn slug doesn’t resemble this name — check it’s the right consultant
                  </p>
                ) : null}
              </div>
            ) : (
              <div className="p-4">
                <Empty>
                  <EmptyHeader>
                    <EmptyMedia variant="icon">
                      <Contact />
                    </EmptyMedia>
                    <EmptyTitle>Contact details not on file yet</EmptyTitle>
                    <EmptyDescription>
                      No email, phone or LinkedIn profile is on file for this consultant yet.
                    </EmptyDescription>
                  </EmptyHeader>
                </Empty>
              </div>
            )}
            {candidate.email || candidate.claimedById ? (
              <div className="flex flex-col gap-2 px-4 pb-4">
                {candidate.claimedById ? (
                  <>
                    <p className="text-sm font-medium">Profile claimed by consultant</p>
                    <p className="text-sm text-muted-foreground">
                      This consultant has claimed their profile and signs in with their own account.
                    </p>
                  </>
                ) : (
                  <>
                <div>
                  <Button type="button" variant="outline" onClick={() => void handleCreateClaimLink()} disabled={claimPending}>
                    {claimPending ? 'Creating link…' : candidate.claimLinkActive ? 'Resend claim link' : 'Create claim link'}
                  </Button>
                </div>
                <p className="text-sm text-muted-foreground">
                  {candidate.claimLinkActive
                    ? 'A claim link is already active. Resending creates a new one and invalidates the previous link.'
                    : 'Emails a one-time link (valid 72 hours) for this consultant to claim their profile and create their own login.'}
                </p>
                {claimLink ? (
                  <div className="flex flex-col gap-2 rounded-md border p-3">
                    <p className="text-sm font-medium">
                      {claimLink.sent ? 'Claim link emailed to the consultant.' : 'Email was not sent — share this link manually.'}
                    </p>
                    <p className="text-sm break-all font-mono">{claimLink.url}</p>
                    <div className="flex flex-wrap items-center gap-2">
                      <Button type="button" variant="outline" onClick={copyClaimLink}>
                        <Copy data-icon="inline-start" />
                        Copy link
                      </Button>
                      <span className="text-sm text-muted-foreground">This link expires in 72 hours.</span>
                      {formatProfileDate(claimLink.expiresAt) ? (
                        <span className="text-sm text-muted-foreground">Expires {formatProfileDate(claimLink.expiresAt)}</span>
                      ) : null}
                    </div>
                  </div>
                ) : null}
                  </>
                )}
              </div>
            ) : null}
          </Section>

          <Section title="Ownership and bench" icon={Building2}>
            <dl className="grid gap-4 p-4">
              <Fact label="Assigned monitor" value={candidate.assigneeName ?? 'Unassigned'} />
              <Fact
                label="Public marketplace"
                value={
                  isPublic
                    ? `Published${formatProfileDate(candidate.publicVisibleAt) ? ' ' + formatProfileDate(candidate.publicVisibleAt) : ''}`
                    : 'Not public'
                }
              />
              <Fact label="Bench table" value={bench?.name ?? 'Bench table unavailable'} />
              {customFieldRows.map((field) => (
                <Fact key={field.key} label={field.label} value={field.value} />
              ))}
            </dl>
            <div className="px-4 pb-4">
              {isAdmin ? (
                <Button
                  type="button"
                  variant={isPublic ? 'outline' : 'default'}
                  disabled={visibilityPending}
                  onClick={() => void togglePublicVisibility()}
                >
                  {isPublic ? 'Unpublish' : 'Publish to public marketplace'}
                </Button>
              ) : (
                <p className="text-sm text-muted-foreground">
                  {isPublic
                    ? 'Published publicly by an admin'
                    : 'Only a company admin or owner can publish this profile publicly'}
                </p>
              )}
            </div>
            {customFieldRows.length === 0 ? (
              <p className="px-4 pb-4 text-sm text-muted-foreground">
                No bench custom fields have values for this consultant.
              </p>
            ) : null}
          </Section>

          <Section title="Notes" icon={FileText}>
            {candidate.notes ? (
              <p className="p-4 text-sm leading-relaxed whitespace-pre-line text-pretty break-words">
                {candidate.notes}
              </p>
            ) : (
              <p className="p-4 text-sm text-muted-foreground">No notes on file.</p>
            )}
          </Section>

          <Section title="Resume and versions" icon={FileText} count={versions.length}>
            <div className="flex flex-col gap-3 p-4">
              {currentResumeText ? (
                <details>
                  <summary className="cursor-pointer text-sm font-medium">
                    Current resume (v{candidate.version})
                  </summary>
                  <pre className="mt-2 max-h-96 overflow-auto rounded-md border bg-muted p-3 text-xs whitespace-pre-wrap break-words">{currentResumeText}</pre>
                </details>
              ) : (
                <p className="text-sm text-muted-foreground">
                  No resume text on file for the current version.
                </p>
              )}
              <div className="flex flex-col">
                <p className="pb-1 text-sm font-medium">Version history</p>
                {versions.length === 0 ? (
                  <p className="text-sm text-muted-foreground">
                    No versions on file. This profile predates versioning, so there is no v1 to
                    show.
                  </p>
                ) : (
                  <ul className="flex flex-col divide-y">
                    {versions.map((version) => (
                      <li key={version.version} className="flex flex-col gap-1 py-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="flex items-center gap-2 text-sm font-medium">
                            v{version.version}
                            {version.isCurrent ? <Badge variant="secondary">Current</Badge> : null}
                          </span>
                          <span className="text-sm text-muted-foreground">
                            {formatProfileDate(version.createdAt) ?? '—'}
                          </span>
                        </div>
                        <span className="text-sm break-words text-muted-foreground">
                          {version.source}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          </Section>
        </div>
      </div>
    </PageShell>
  )
}

function ProfilePending() {
  return (
    <PageShell title="Consultant profile" description="Loading the permanent profile…">
      <div className="grid gap-4 lg:grid-cols-3">
        <div className="flex flex-col gap-4 lg:col-span-2">
          <Skeleton className="h-48 w-full" />
          <Skeleton className="h-28 w-full" />
          <Skeleton className="h-64 w-full" />
        </div>
        <div className="flex flex-col gap-4">
          <Skeleton className="h-32 w-full" />
          <Skeleton className="h-48 w-full" />
          <Skeleton className="h-64 w-full" />
        </div>
      </div>
    </PageShell>
  )
}

function Section({
  title,
  icon: Icon,
  count,
  children,
}: {
  title: string
  icon: LucideIcon
  count?: number
  children: ReactNode
}) {
  return (
    <PageSurface label={title}>
      <div className="flex items-center justify-between gap-2 border-b px-4 py-3">
        <h2 className="flex items-center gap-2 text-sm font-semibold tracking-tight">
          <Icon className="size-4 text-muted-foreground" aria-hidden />
          {title}
        </h2>
        {count === undefined ? null : <Badge variant="secondary">{count}</Badge>}
      </div>
      {children}
    </PageSurface>
  )
}

function Fact({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <dt className="text-sm break-words text-muted-foreground">{label}</dt>
      <dd className="text-sm font-medium break-words">{value}</dd>
    </div>
  )
}