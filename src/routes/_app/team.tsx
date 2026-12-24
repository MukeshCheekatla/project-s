import { useEffect, useRef, useState, type FormEvent } from "react"
import { createFileRoute, useRouter } from "@tanstack/react-router"
import {
  flexRender,
  getCoreRowModel,
  useReactTable,
  type ColumnDef,
} from "@tanstack/react-table"
import { Check, Copy, Crown, LogOut, MailPlus, Pencil, Plus, RefreshCw, Send, Trash2, TriangleAlert, UserPlus, X } from "lucide-react"

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { Skeleton } from "@/components/ui/skeleton"
import { Spinner } from "@/components/ui/spinner"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { ConfirmAlertDialog } from "@/components/wrappers/alert-dialog"
import { Button } from "@/components/wrappers/button"
import { Dialog } from "@/components/wrappers/dialog"
import { Input } from "@/components/wrappers/input"
import { Label } from "@/components/wrappers/label"
import { SelectField } from "@/components/wrappers/select"
import { toast } from "@/components/wrappers/toast"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/wrappers/tooltip"
import { PRODUCT_ROLE_LABELS } from "@/features/teams"
import {
  addCompanyDomain,
  createInvitation,
  createTeam,
  getInboundEmail,
  getTeamContext,
  listInvitations,
  listMyTeams,
  listTeamMembers,
  removeCompanyDomain,
  removeTeamMember,
  renameTeam,
  resendInvitation,
  revokeInvitation,
  rotateInboundEmail,
  updateCompanyProfile,
  updateMemberDesk,
updateMemberRole,
  transferOwnership,
  leaveTeam,
} from "@/features/teams/functions"
import { PageShell, PageSurface } from "@/features/shell"

export const Route = createFileRoute("/_app/team")({
  loader: async () => {
    // Context/teams/members are core and still throw to RouteError; the
    // invitations list is auxiliary and falls back to [].
    const [context, teams, members, invitations] = await Promise.all([
      getTeamContext(),
      listMyTeams(),
      listTeamMembers(),
      listInvitations().catch(() => []),
    ])
    return { context, teams, members, invitations }
  },
  component: TeamPage,
})

const date = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
})

type Member = Awaited<ReturnType<typeof listTeamMembers>>[number]
type Invitation = Awaited<ReturnType<typeof listInvitations>>[number]

function TeamPage() {
  const { context, teams, members, invitations } = Route.useLoaderData()
  const router = useRouter()
  const isAdmin = context.role === "owner" || context.role === "admin"
  const isOwner = context.role === "owner"
  const emailDomains = context.domains ?? (context.domain ? [context.domain] : [])

  const [renameOpen, setRenameOpen] = useState(false)
  const [renameName, setRenameName] = useState("")
  const [renameError, setRenameError] = useState<string | null>(null)
  const [renameBusy, setRenameBusy] = useState(false)

  const [newOpen, setNewOpen] = useState(false)
  const [newName, setNewName] = useState("")
  const [newError, setNewError] = useState<string | null>(null)
  const [newBusy, setNewBusy] = useState(false)

  const [profileOpen, setProfileOpen] = useState(false)
  const [profileWebsite, setProfileWebsite] = useState("")
  const [profileLinkedin, setProfileLinkedin] = useState("")
  const [profileError, setProfileError] = useState<string | null>(null)
  const [profileBusy, setProfileBusy] = useState(false)

  const [inviteOpen, setInviteOpen] = useState(false)
  const [memberQuery, setMemberQuery] = useState("")
  const [inviteEmail, setInviteEmail] = useState("")
  const [invitePersona, setInvitePersona] = useState("")
  const [inviteError, setInviteError] = useState<string | null>(null)
  const [inviteBusy, setInviteBusy] = useState(false)
  const [inviteLink, setInviteLink] = useState<{ email: string; link: string; logged: boolean } | null>(null)
  const [inviteLinkCopied, setInviteLinkCopied] = useState(false)
  const inviteLinkInputRef = useRef<HTMLInputElement>(null)

  const [domainValue, setDomainValue] = useState("")
  const [domainError, setDomainError] = useState<string | null>(null)
  const [domainBusy, setDomainBusy] = useState(false)
  const [removeDomainFor, setRemoveDomainFor] = useState<string | null>(null)

  const [inboundEmail, setInboundEmail] = useState<Awaited<ReturnType<typeof getInboundEmail>> | null>(null)
  const [inboundLoading, setInboundLoading] = useState(isAdmin)
  const [inboundCopied, setInboundCopied] = useState(false)
  const [inboundError, setInboundError] = useState<string | null>(null)
  const [inboundReloadKey, setInboundReloadKey] = useState(0)
  const [rotateInboundOpen, setRotateInboundOpen] = useState(false)

  useEffect(() => {
    if (!isAdmin) return
    let cancelled = false
    getInboundEmail()
      .then((record) => {
        if (cancelled) return
        setInboundError(null)
        // Never overwrite a freshly generated/rotated plaintext with a later null.
        setInboundEmail((current) => (current?.address ? current : record))
      })
      .catch((error) => {
        if (!cancelled) {
          setInboundError(
            error instanceof Error ? error.message : "Could not load the auto-post address",
          )
        }
      })
      .finally(() => {
        if (!cancelled) setInboundLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [isAdmin, inboundReloadKey])

  const [removeFor, setRemoveFor] = useState<Member | null>(null)
  const [transferFor, setTransferFor] = useState<Member | null>(null)
  const [leaveOpen, setLeaveOpen] = useState(false)
  const [revokeFor, setRevokeFor] = useState<Invitation | null>(null)

  function refresh() {
    void router.invalidate()
  }

  async function handleRename(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setRenameError(null)
    setRenameBusy(true)
    try {
      await renameTeam({ data: { name: renameName } })
      toast.success("Company renamed")
      setRenameOpen(false)
      refresh()
    } catch (error) {
      const message = error instanceof Error ? error.message : "Could not rename the company"
      setRenameError(message)
      toast.error(message)
    } finally {
      setRenameBusy(false)
    }
  }

  async function handleCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setNewError(null)
    setNewBusy(true)
    try {
      await createTeam({ data: { name: newName } })
      toast.success("Company created")
      setNewOpen(false)
      refresh()
    } catch (error) {
      const message = error instanceof Error ? error.message : "Could not create the company"
      setNewError(message)
      toast.error(message)
    } finally {
      setNewBusy(false)
    }
  }

  async function handleProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setProfileError(null)
    setProfileBusy(true)
    try {
      await updateCompanyProfile({ data: { websiteUrl: profileWebsite, linkedinUrl: profileLinkedin } })
      toast.success("Company profile saved")
      setProfileOpen(false)
      refresh()
    } catch (error) {
      const message = error instanceof Error ? error.message : "Could not save the company profile"
      setProfileError(message)
      toast.error(message)
    } finally {
      setProfileBusy(false)
    }
  }

  async function handleAddDomain(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setDomainError(null)
    setDomainBusy(true)
    try {
      await addCompanyDomain({ data: { domain: domainValue } })
      toast.success("Email domain added")
      setDomainValue("")
      refresh()
    } catch (error) {
      const message = error instanceof Error ? error.message : "Could not add the email domain"
      setDomainError(message)
      toast.error(message)
    } finally {
      setDomainBusy(false)
    }
  }

  async function handleRemoveDomain() {
    if (!removeDomainFor) return
    const domain = removeDomainFor
    try {
      await removeCompanyDomain({ data: { domain } })
      toast.success("Email domain removed")
      refresh()
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not remove the email domain")
    }
  }

  async function handleRotateInbound() {
    try {
      const record = await rotateInboundEmail()
      setInboundEmail(record)
      setInboundCopied(false)
      toast.success("New auto-post address created")
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Could not rotate the auto-post address",
      )
    }
  }

  async function handleCopyInbound() {
    if (!inboundEmail?.address) return
    try {
      await navigator.clipboard.writeText(inboundEmail.address)
      setInboundCopied(true)
      window.setTimeout(() => setInboundCopied(false), 2000)
      toast.success("Address copied")
    } catch {
      toast.error("Could not copy the address")
    }
  }

  function clearInviteLink() {
    setInviteLink(null)
    setInviteLinkCopied(false)
  }

  async function handleCopyInviteLink() {
    if (!inviteLink) return
    try {
      await navigator.clipboard.writeText(inviteLink.link)
      setInviteLinkCopied(true)
      window.setTimeout(() => setInviteLinkCopied(false), 2000)
      toast.success("Invite link copied")
    } catch {
      inviteLinkInputRef.current?.focus()
      inviteLinkInputRef.current?.select()
    }
  }

  async function handleInvite(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (invitePersona !== "bsr" && invitePersona !== "tr") return
    setInviteError(null)
    setInviteBusy(true)
    try {
      const result = await createInvitation({
        data: { email: inviteEmail, productRole: invitePersona },
      })
      toast.success(
        result.delivery === "logged"
          ? "Invite created for " + result.email + " \u2014 no email was sent (mail not configured)"
          : "Invite sent to " + result.email,
      )
      setInviteLink({ email: result.email, link: result.link, logged: result.delivery === "logged" })
      setInviteOpen(false)
      refresh()
    } catch (error) {
      const message = error instanceof Error ? error.message : "Could not create the invite"
      setInviteError(message)
      toast.error(message)
      // The row is committed before the mail attempt: show it even when mail failed.
      refresh()
    } finally {
      setInviteBusy(false)
    }
  }

  async function handleResend(invitation: Invitation) {
    try {
      const result = await resendInvitation({ data: { id: invitation.id } })
      toast.success(
        result.delivery === "logged"
          ? "New invite link created for " + result.email + " \u2014 no email was sent (mail not configured)"
          : "Invite email resent to " + result.email,
      )
      setInviteLink({ email: result.email, link: result.link, logged: result.delivery === "logged" })
      refresh()
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not resend the invite")
    }
  }

  async function handleRevoke() {
    if (!revokeFor) return
    const invitation = revokeFor
    try {
      await revokeInvitation({ data: { id: invitation.id } })
      toast.success("Invite revoked")
      refresh()
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not revoke the invite")
    }
  }

  async function handleRole(member: Member, role: string) {
    if (role === member.role) return
    try {
      await updateMemberRole({ data: { userId: member.userId, role: role as "admin" | "member" } })
      toast.success("Role updated for " + member.name)
      refresh()
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not update the role")
      refresh()
    }
  }

  async function handleDesk(member: Member, desk: string) {
    const current = member.productRole ?? "employer"
    if (desk === current) return
    try {
      await updateMemberDesk({ data: { userId: member.userId, desk: desk as "bsr" | "tr" | "employer" } })
      toast.success("Desk updated for " + member.name)
      refresh()
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not update the desk")
      refresh()
    }
  }

  async function handleTransfer() {
    if (!transferFor) return
    const member = transferFor
    try {
      await transferOwnership({ data: { userId: member.userId } })
      toast.success("Ownership transferred to " + member.name)
      refresh()
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not transfer ownership")
    }
  }

  async function handleLeave() {
    try {
      await leaveTeam()
      toast.success("You left the company")
      refresh()
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not leave the company")
    }
  }

  async function handleRemove() {
    if (!removeFor) return
    const member = removeFor
    try {
      await removeTeamMember({ data: { userId: member.userId } })
      toast.success("Member removed")
      refresh()
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not remove the member")
    }
  }

  // Shared by the members table and the mobile cards so the role/desk/action
  // guards and handlers stay identical in both layouts.
  function renderRoleControl(member: Member) {
    // Only the owner promotes/demotes, never on themselves, and the owner
    // role moves only through an explicit ownership transfer.
    const canChangeRole = isOwner && member.userId !== context.userId && member.role !== "owner"
    if (!canChangeRole) {
      return (
        <Badge
          variant={
            member.role === "owner" ? "default" : member.role === "admin" ? "secondary" : "outline"
          }
        >
          {member.role}
        </Badge>
      )
    }
    return (
      <SelectField
        label={"Role for " + member.name}
        labelClassName="sr-only"
        name="member-role"
        className="w-32"
        value={member.role}
        options={[
          { value: "admin", label: "Admin" },
          { value: "member", label: "Member" },
        ]}
        onValueChange={(v) => {
          if (v) void handleRole(member, v)
        }}
      />
    )
  }

  function renderDeskControl(member: Member) {
    const deskLabel =
      member.productRole === "bsr"
        ? PRODUCT_ROLE_LABELS.bsr
        : member.productRole === "tr"
          ? PRODUCT_ROLE_LABELS.tr
          : member.productRole === null
            ? "Employer — all desks"
            : member.productRole
    // Admins assign desks, never on themselves; the owner row stays static
    // (mirrors the role column's self/owner guards).
    const canChangeDesk = isAdmin && member.userId !== context.userId && member.role !== "owner"
    if (!canChangeDesk) {
      return <Badge variant="secondary">{deskLabel}</Badge>
    }
    return (
      <SelectField
        label={"Desk for " + member.name}
        labelClassName="sr-only"
        name="member-desk"
        className="w-52"
        value={member.productRole ?? "employer"}
        options={[
          { value: "bsr", label: PRODUCT_ROLE_LABELS.bsr },
          { value: "tr", label: PRODUCT_ROLE_LABELS.tr },
          { value: "employer", label: "Employer — all desks" },
        ]}
        onValueChange={(v) => {
          if (v) void handleDesk(member, v)
        }}
      />
    )
  }

  function renderMemberActions(member: Member) {
    if (member.userId === context.userId) {
      return (
        <div className="flex justify-end">
          <Tooltip>
            <TooltipTrigger asChild>
              <span>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label="Leave company"
                  disabled={member.role === "owner"}
                  onClick={() => setLeaveOpen(true)}
                >
                  <LogOut />
                </Button>
              </span>
            </TooltipTrigger>
            <TooltipContent>
              {member.role === "owner"
                ? "Transfer ownership before leaving"
                : "Leave company"}
            </TooltipContent>
          </Tooltip>
        </div>
      )
    }
    // The owner is never removable; an admin can remove ordinary members,
    // and only the owner can remove another admin.
    const canRemove =
      isAdmin && member.role !== "owner" && (member.role !== "admin" || isOwner)
    const canTransfer = isOwner
    if (!canRemove && !canTransfer) return null
    return (
      <div className="flex justify-end gap-1">
        {canTransfer ? (
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label={"Transfer ownership to " + member.name}
                onClick={() => setTransferFor(member)}
              >
                <Crown />
              </Button>
            </TooltipTrigger>
            <TooltipContent>Transfer ownership</TooltipContent>
          </Tooltip>
        ) : null}
        {canRemove ? (
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label={"Remove " + member.name}
                onClick={() => setRemoveFor(member)}
              >
                <Trash2 />
              </Button>
            </TooltipTrigger>
            <TooltipContent>Remove member</TooltipContent>
          </Tooltip>
        ) : null}
      </div>
    )
  }

  function renderInvitationActions(invitation: Invitation) {
    return (
      <div className="flex justify-end gap-1">
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label={"Resend invite to " + invitation.email}
              onClick={() => void handleResend(invitation)}
            >
              <Send />
            </Button>
          </TooltipTrigger>
          <TooltipContent>Resend invite</TooltipContent>
        </Tooltip>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label={"Revoke invite for " + invitation.email}
              onClick={() => setRevokeFor(invitation)}
            >
              <Trash2 />
            </Button>
          </TooltipTrigger>
          <TooltipContent>Revoke invite</TooltipContent>
        </Tooltip>
      </div>
    )
  }

  const columns: Array<ColumnDef<Member>> = [
    {
      accessorKey: "name",
      header: "Member",
      cell: ({ row }) => (
        <>
          <span className="flex items-center gap-2 font-medium">
            {row.original.name}
            {row.original.isCreator ? <Badge>Main</Badge> : null}
          </span>
          <span className="block text-xs text-muted-foreground">{row.original.email}</span>
        </>
      ),
    },
    {
      accessorKey: "role",
      header: "Role",
      cell: ({ row }) => renderRoleControl(row.original),
    },
    {
      accessorKey: "productRole",
      header: "Desk",
      cell: ({ row }) => renderDeskControl(row.original),
    },
    {
      accessorKey: "joinedAt",
      header: "Joined",
      cell: ({ row }) => date.format(new Date(row.original.joinedAt)),
    },
    {
      accessorKey: "assignedConsultants",
      header: () => <span className="block text-right">Consultants</span>,
      cell: ({ row }) => (
        <span className="block text-right tabular-nums">{row.original.assignedConsultants}</span>
      ),
    },
    {
      accessorKey: "openSubmissions",
      header: () => <span className="block text-right">Open submissions</span>,
      cell: ({ row }) => (
        <span className="block text-right tabular-nums">{row.original.openSubmissions}</span>
      ),
    },
    {
      id: "actions",
      header: "Actions",
      enableSorting: false,
      cell: ({ row }: { row: { original: Member } }) => renderMemberActions(row.original),
    } satisfies ColumnDef<Member>,
  ]

  const memberFilter = memberQuery.trim().toLowerCase()
  const filteredMembers = memberFilter
    ? members.filter(
        (member) =>
          member.name.toLowerCase().includes(memberFilter) ||
          member.email.toLowerCase().includes(memberFilter),
      )
    : members

  const table = useReactTable({
    data: filteredMembers,
    columns,
    getCoreRowModel: getCoreRowModel(),
  })

  return (
    <PageShell
      title="Team"
      description={"Members and access for " + context.teamName + "."}
      actions={
        <>
          {isAdmin ? (
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setInviteEmail("")
                setInvitePersona("")
                setInviteError(null)
                clearInviteLink()
                setInviteOpen(true)
              }}
            >
              <UserPlus data-icon="inline-start" />
              Invite teammate
            </Button>
          ) : null}
          <Button
            type="button"
            onClick={() => {
              setNewName("")
              setNewError(null)
              setNewOpen(true)
            }}
          >
            <Plus data-icon="inline-start" />
            New company
          </Button>
        </>
      }
    >
      <p className="text-sm text-muted-foreground">
        {context.teamName} {"·"} Your role: <span className="capitalize">{context.role}</span> {"·"} {members.length} members {"·"} {teams.length} {teams.length === 1 ? "company" : "companies"}
      </p>

      {inviteLink ? (
        <Alert>
          <MailPlus />
          <AlertTitle>Invite link for {inviteLink.email}</AlertTitle>
          <AlertDescription>
            <span className="block">
              {inviteLink.logged
                ? "No email was sent (mail is not configured). Share this link directly."
                : "Share this link or wait for the email invite."}
            </span>
            <span className="mt-3 flex flex-wrap items-center gap-2">
              <Input
                ref={inviteLinkInputRef}
                readOnly
                value={inviteLink.link}
                aria-label={"Invite link for " + inviteLink.email}
                className="min-w-0 flex-1"
                onFocus={(event) => event.currentTarget.select()}
              />
              <Button type="button" variant="outline" onClick={() => void handleCopyInviteLink()}>
                {inviteLinkCopied ? <Check data-icon="inline-start" /> : <Copy data-icon="inline-start" />}
                {inviteLinkCopied ? "Copied" : "Copy link"}
              </Button>
              <Button type="button" variant="ghost" size="icon" aria-label="Dismiss invite link" onClick={clearInviteLink}>
                <X />
              </Button>
            </span>
          </AlertDescription>
        </Alert>
      ) : null}

      <PageSurface label="Company">
        <div className="flex flex-col gap-4 px-4 py-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-col">
              <span className="text-sm text-muted-foreground">Company</span>
              <span className="font-medium">{context.teamName}</span>
            </div>
            {isAdmin ? (
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setProfileWebsite(context.websiteUrl ?? "")
                    setProfileLinkedin(context.linkedinUrl ?? "")
                    setProfileError(null)
                    setProfileOpen(true)
                  }}
                >
                  <Pencil data-icon="inline-start" />
                  Edit profile
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setRenameName(context.teamName)
                    setRenameError(null)
                    setRenameOpen(true)
                  }}
                >
                  <Pencil data-icon="inline-start" />
                  Rename
                </Button>
              </div>
            ) : null}
          </div>
          <dl className="grid gap-3 sm:grid-cols-2">
            <div className="flex min-w-0 flex-col gap-1">
              <dt className="text-sm text-muted-foreground">Website</dt>
              <dd className="min-w-0 truncate text-sm">
                {context.websiteUrl ? (
                  <a
                    href={context.websiteUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="font-medium underline-offset-4 hover:underline"
                  >
                    {context.websiteUrl}
                  </a>
                ) : (
                  <span className="text-muted-foreground">Not set</span>
                )}
              </dd>
            </div>
            <div className="flex min-w-0 flex-col gap-1">
              <dt className="text-sm text-muted-foreground">LinkedIn</dt>
              <dd className="min-w-0 truncate text-sm">
                {context.linkedinUrl ? (
                  <a
                    href={context.linkedinUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="font-medium underline-offset-4 hover:underline"
                  >
                    {context.linkedinUrl}
                  </a>
                ) : (
                  <span className="text-muted-foreground">Not set</span>
                )}
              </dd>
            </div>
            {context.domain ? (
              <div className="flex min-w-0 flex-col gap-1">
                <dt className="text-sm text-muted-foreground">Email domain</dt>
                <dd className="min-w-0 truncate text-sm">{context.domain}</dd>
              </div>
            ) : null}
          </dl>
        </div>
      </PageSurface>

      <PageSurface label="Email domains">
        <div className="flex flex-col gap-4 px-4 py-4">
          <p className="text-sm text-muted-foreground">
            People who sign up with one of these domains join this company.
          </p>
          {emailDomains.length === 0 ? (
            <p className="text-sm text-muted-foreground">No email domain set.</p>
          ) : (
            <ul className="flex flex-col gap-2">
              {emailDomains.map((domain) => (
                <li key={domain} className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-2 text-sm font-medium">
                    {domain}
                    {domain === context.domain ? <Badge>Primary</Badge> : null}
                  </span>
                  {isAdmin && domain !== context.domain ? (
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      aria-label={"Remove email domain " + domain}
                      onClick={() => setRemoveDomainFor(domain)}
                    >
                      <Trash2 />
                    </Button>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
          {isAdmin ? (
            <>
              <form onSubmit={handleAddDomain} className="flex flex-wrap items-end gap-2">
                <div className="flex flex-col gap-1">
                  <Label htmlFor="company-domain">Add email domain</Label>
                  <Input
                    id="company-domain"
                    value={domainValue}
                    onChange={(event) => setDomainValue(event.target.value)}
                    placeholder="alternate-company.com"
                    autoComplete="off"
                    required
                  />
                </div>
                <Button type="submit" disabled={domainBusy}>
                  {domainBusy ? <Spinner data-icon="inline-start" /> : null}
                  {domainBusy ? "Adding…" : "Add domain"}
                </Button>
              </form>
              {domainError ? (
                <Alert variant="destructive">
                  <TriangleAlert />
                  <AlertTitle>Could not add the email domain</AlertTitle>
                  <AlertDescription>{domainError}</AlertDescription>
                </Alert>
              ) : null}
            </>
          ) : null}
        </div>
      </PageSurface>

      {isAdmin ? (
        <PageSurface label="Auto-post jobs by email">
          <div className="flex flex-col gap-4 px-4 py-4">
            <p className="text-sm text-muted-foreground">
              Add this secret address to your job distribution list — every job
              emailed to it is posted in your workspace automatically (as a
              private job you can review and publish).
            </p>
            {inboundLoading ? (
              <Skeleton className="h-9 w-full max-w-md" />
            ) : inboundError ? (
              <Alert variant="destructive">
                <AlertTitle>Could not load the auto-post address</AlertTitle>
                <AlertDescription>
                  <span className="block">{inboundError}</span>
                  <Button
                    type="button"
                    variant="outline"
                    className="mt-3"
                    onClick={() => {
                      setInboundError(null)
                      setInboundLoading(true)
                      setInboundReloadKey((k) => k + 1)
                    }}
                  >
                    Retry
                  </Button>
                </AlertDescription>
              </Alert>
            ) : !inboundEmail || !inboundEmail.configured ? (
              <p className="text-sm text-muted-foreground">
                Not configured yet. Once auto-post email is set up, your secret address
                will appear here.
              </p>
            ) : inboundEmail.address ? (
              <>
                <div className="flex flex-wrap items-center gap-2 rounded-md border px-3 py-2">
                  <span className="min-w-0 font-mono text-sm break-all">{inboundEmail.address}</span>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => void handleCopyInbound()}
                  >
                    {inboundCopied ? (
                      <Check data-icon="inline-start" />
                    ) : (
                      <Copy data-icon="inline-start" />
                    )}
                    {inboundCopied ? "Copied" : "Copy"}
                  </Button>
                </div>
                <p className="text-sm text-muted-foreground">
                  Keep this address secret — anyone who has it can post jobs into
                  this company. Update your distribution lists after rotating: the old
                  address stops working.
                </p>
              </>
            ) : (
              <p className="text-sm text-muted-foreground">
                Your secret address is active. Rotate it to generate and reveal a new
                address (the old one stops working).
              </p>
            )}
            {isOwner && inboundEmail?.configured ? (
              <div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setRotateInboundOpen(true)}
                >
                  <RefreshCw data-icon="inline-start" />
                  Rotate address
                </Button>
              </div>
            ) : null}
          </div>
        </PageSurface>
      ) : null}

      {isAdmin ? (
        <PageSurface label="Pending invites">
          {invitations.length === 0 ? (
            <div className="px-4 py-4">
              <Empty>
                <EmptyHeader>
                  <EmptyMedia variant="icon">
                    <MailPlus />
                  </EmptyMedia>
                  <EmptyTitle>No pending invites.</EmptyTitle>
                  <EmptyDescription>
                    Invite a teammate and it stays here until they accept or it expires.
                  </EmptyDescription>
                </EmptyHeader>
              </Empty>
            </div>
          ) : (
            <>
              <div className="flex flex-col gap-3 p-4 sm:hidden">
                {invitations.map((invitation) => (
                  <div
                    key={invitation.id}
                    className="flex flex-col gap-2 rounded-lg border bg-card p-3 shadow-sm"
                  >
                    <div className="flex min-w-0 flex-col">
                      <span className="flex items-center gap-2 font-medium">
                        {invitation.email}
                        {invitation.state === "expired" ? (
                          <Badge variant="outline">Expired</Badge>
                        ) : null}
                      </span>
                      <span className="text-sm text-muted-foreground">{invitation.invitedByName}</span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant="secondary">
                        {invitation.productRole === "bsr" ? "Bench Sales desk" : "Technical Recruiting desk"}
                      </Badge>
                      <Badge variant="outline">{invitation.role}</Badge>
                    </div>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
                      <span>Sent {date.format(new Date(invitation.lastSentAt))}</span>
                      <span>Expires {date.format(new Date(invitation.expiresAt))}</span>
                    </div>
                    {renderInvitationActions(invitation)}
                  </div>
                ))}
              </div>
              <div className="hidden sm:block">
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Email</TableHead>
                    <TableHead>Persona</TableHead>
                    <TableHead>Role</TableHead>
                    <TableHead>Invited by</TableHead>
                    <TableHead>Sent</TableHead>
                    <TableHead>Expires</TableHead>
                    <TableHead className="text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {invitations.map((invitation) => (
                    <TableRow key={invitation.id}>
                      <TableCell>
                        <span className="flex items-center gap-2 font-medium">
                          {invitation.email}
                          {invitation.state === "expired" ? (
                            <Badge variant="outline">Expired</Badge>
                          ) : null}
                        </span>
                      </TableCell>
                      <TableCell>
                        <Badge variant="secondary">
                          {invitation.productRole === "bsr" ? "Bench Sales desk" : "Technical Recruiting desk"}
                        </Badge>
                      </TableCell>
                      <TableCell>
                        <Badge variant="outline">{invitation.role}</Badge>
                      </TableCell>
                      <TableCell>{invitation.invitedByName}</TableCell>
                      <TableCell>{date.format(new Date(invitation.lastSentAt))}</TableCell>
                      <TableCell>{date.format(new Date(invitation.expiresAt))}</TableCell>
                      <TableCell>{renderInvitationActions(invitation)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
              </div>
            </>
          )}
        </PageSurface>
      ) : null}

      <PageSurface label="Team members">
        <div className="border-b px-4 py-3">
          <div className="flex max-w-sm flex-col gap-1">
            <Label htmlFor="member-search">Search members</Label>
            <Input
              id="member-search"
              value={memberQuery}
              onChange={(event) => setMemberQuery(event.target.value)}
              placeholder="Name or email"
            />
          </div>
        </div>
        <p className="border-b px-4 py-3 text-sm text-muted-foreground">
          {memberFilter
            ? `Showing ${filteredMembers.length} of ${members.length} members`
            : `${members.length} ${members.length === 1 ? "member" : "members"}`}
        </p>
        {memberFilter && filteredMembers.length === 0 ? (
          <Empty>
            <EmptyHeader>
              <EmptyTitle>No members match</EmptyTitle>
              <EmptyDescription>Clear the search to see every member.</EmptyDescription>
            </EmptyHeader>
            <EmptyContent>
              <Button type="button" variant="outline" onClick={() => setMemberQuery("")}>
                Clear search
              </Button>
            </EmptyContent>
          </Empty>
        ) : (
          <>
            <div className="flex flex-col gap-3 p-4 sm:hidden">
              {filteredMembers.map((member) => (
                <div
                  key={member.userId}
                  className="flex flex-col gap-2 rounded-lg border bg-card p-3 shadow-sm"
                >
                  <div className="flex min-w-0 flex-col">
                    <span className="flex items-center gap-2 font-medium">
                      {member.name}
                      {member.isCreator ? <Badge>Main</Badge> : null}
                    </span>
                    <span className="block text-xs text-muted-foreground">{member.email}</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {renderRoleControl(member)}
                    {renderDeskControl(member)}
                  </div>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
                    <span>Joined {date.format(new Date(member.joinedAt))}</span>
                    <span>{member.assignedConsultants} consultants</span>
                    <span>{member.openSubmissions} open submissions</span>
                  </div>
                  {renderMemberActions(member)}
                </div>
              ))}
            </div>
            <div className="hidden sm:block">
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              {table.getHeaderGroups().map((headerGroup) => (
                <TableRow key={headerGroup.id}>
                  {headerGroup.headers.map((header) => (
                    <TableHead key={header.id}>
                      {header.isPlaceholder ? null : flexRender(header.column.columnDef.header, header.getContext())}
                    </TableHead>
                  ))}
                </TableRow>
              ))}
            </TableHeader>
            <TableBody>
              {table.getRowModel().rows.map((row) => (
                <TableRow key={row.id}>
                  {row.getVisibleCells().map((cell) => (
                    <TableCell key={cell.id}>{flexRender(cell.column.columnDef.cell, cell.getContext())}</TableCell>
                  ))}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
            </div>
          </>
        )}
      </PageSurface>

      <Dialog
        open={inviteOpen}
        onOpenChange={setInviteOpen}
        title="Invite teammate"
        description="They'll get an email with a link to set their password."
      >
        <form onSubmit={handleInvite} className="flex flex-col gap-4">
          <div className="flex flex-col gap-1">
            <Label htmlFor="invite-email">Email</Label>
            <Input
              id="invite-email"
              type="email"
              autoComplete="off"
              value={inviteEmail}
              onChange={(event) => setInviteEmail(event.target.value)}
              required
            />
          </div>
          <SelectField
            label="Desk"
            name="invite-persona"
            value={invitePersona || null}
            onValueChange={(value) => setInvitePersona(value ?? "")}
            placeholder="Choose a desk"
            options={[
              { value: "bsr", label: PRODUCT_ROLE_LABELS.bsr },
              { value: "tr", label: PRODUCT_ROLE_LABELS.tr },
            ]}
          />
          {inviteError ? (
            <Alert variant="destructive">
              <TriangleAlert />
              <AlertTitle>Could not send the invite</AlertTitle>
              <AlertDescription>{inviteError}</AlertDescription>
            </Alert>
          ) : null}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => setInviteOpen(false)}>
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={inviteBusy || (invitePersona !== "bsr" && invitePersona !== "tr")}
            >
              {inviteBusy ? <Spinner data-icon="inline-start" /> : null}
              {inviteBusy ? "Sending…" : "Send invite"}
            </Button>
          </div>
        </form>
      </Dialog>

      <Dialog open={renameOpen} onOpenChange={setRenameOpen} title="Rename company" description="The new name shows for every member.">
        <form onSubmit={handleRename} className="flex flex-col gap-4">
          <div className="flex flex-col gap-1">
            <Label htmlFor="team-rename">Company name</Label>
            <Input id="team-rename" value={renameName} onChange={(event) => setRenameName(event.target.value)} required />
          </div>
          {renameError ? (
            <Alert variant="destructive">
              <TriangleAlert />
              <AlertTitle>Could not rename</AlertTitle>
              <AlertDescription>{renameError}</AlertDescription>
            </Alert>
          ) : null}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => setRenameOpen(false)}>Cancel</Button>
            <Button type="submit" disabled={renameBusy}>{renameBusy ? "Saving…" : "Save"}</Button>
          </div>
        </form>
      </Dialog>

      <Dialog
        open={profileOpen}
        onOpenChange={setProfileOpen}
        title="Edit company profile"
        description="This profile is shared by everyone in your company."
      >
        <form onSubmit={handleProfile} className="flex flex-col gap-4">
          <div className="flex flex-col gap-1">
            <Label htmlFor="team-website">Company website</Label>
            <Input
              id="team-website"
              type="text"
              inputMode="url"
              autoComplete="url"
              spellCheck={false}
              value={profileWebsite}
              onChange={(event) => setProfileWebsite(event.target.value)}
              required
            />
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor="team-linkedin">Company LinkedIn</Label>
            <Input
              id="team-linkedin"
              type="text"
              inputMode="url"
              autoComplete="url"
              spellCheck={false}
              value={profileLinkedin}
              onChange={(event) => setProfileLinkedin(event.target.value)}
              required
            />
          </div>
          {profileError ? (
            <Alert variant="destructive">
              <TriangleAlert />
              <AlertTitle>Could not save the profile</AlertTitle>
              <AlertDescription>{profileError}</AlertDescription>
            </Alert>
          ) : null}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => setProfileOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={profileBusy}>
              {profileBusy ? "Saving…" : "Save"}
            </Button>
          </div>
        </form>
      </Dialog>

      <Dialog open={newOpen} onOpenChange={setNewOpen} title="New company" description="Creates a company with you as its owner and makes it active.">
        <form onSubmit={handleCreate} className="flex flex-col gap-4">
          <div className="flex flex-col gap-1">
            <Label htmlFor="team-new">Company name</Label>
            <Input id="team-new" value={newName} onChange={(event) => setNewName(event.target.value)} required />
          </div>
          {newError ? (
            <Alert variant="destructive">
              <TriangleAlert />
              <AlertTitle>Could not create</AlertTitle>
              <AlertDescription>{newError}</AlertDescription>
            </Alert>
          ) : null}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => setNewOpen(false)}>Cancel</Button>
            <Button type="submit" disabled={newBusy}>{newBusy ? "Creating…" : "Create company"}</Button>
          </div>
        </form>
      </Dialog>

      <ConfirmAlertDialog
        open={removeDomainFor !== null}
        onOpenChange={(open) => {
          if (!open) setRemoveDomainFor(null)
        }}
        title="Remove email domain?"
        description={
          removeDomainFor
            ? "People signing up with " + removeDomainFor + " will no longer join " + context.teamName + "."
            : undefined
        }
        confirmLabel="Remove domain"
        confirmVariant="destructive"
        onConfirm={() => void handleRemoveDomain()}
      />

      <ConfirmAlertDialog
        open={rotateInboundOpen}
        onOpenChange={(open) => {
          if (!open) setRotateInboundOpen(false)
        }}
        title="Rotate auto-post address?"
        description="A new secret address will be generated and the old one stops working immediately. Update your distribution lists with the new address."
        confirmLabel="Rotate address"
        confirmVariant="destructive"
        onConfirm={() => void handleRotateInbound()}
      />

      <ConfirmAlertDialog
        open={revokeFor !== null}
        onOpenChange={(open) => {
          if (!open) setRevokeFor(null)
        }}
        title="Revoke invite?"
        description={
          revokeFor
            ? "The invite link sent to " + revokeFor.email + " stops working immediately."
            : undefined
        }
        confirmLabel="Revoke invite"
        confirmVariant="destructive"
        onConfirm={() => void handleRevoke()}
      />

      <ConfirmAlertDialog
        open={removeFor !== null}
        onOpenChange={(open) => {
          if (!open) setRemoveFor(null)
        }}
        title="Remove member?"
        description={
          removeFor
            ? "Remove " + removeFor.name + " from " + context.teamName + "? They lose access immediately."
            : undefined
        }
        confirmLabel="Remove member"
        confirmVariant="destructive"
        onConfirm={() => void handleRemove()}
      />

      <ConfirmAlertDialog
        open={transferFor !== null}
        onOpenChange={(open) => {
          if (!open) setTransferFor(null)
        }}
        title="Transfer ownership?"
        description={
          transferFor
            ? "Make " +
              transferFor.name +
              " the owner of " +
              context.teamName +
              "? You become an admin and can no longer manage owners."
            : undefined
        }
        confirmLabel="Transfer ownership"
        onConfirm={() => void handleTransfer()}
      />

      <ConfirmAlertDialog
        open={leaveOpen}
        onOpenChange={setLeaveOpen}
        title="Leave company?"
        description={
          "Leave " +
          context.teamName +
          "? Your MCP tokens for this company are revoked and you lose access immediately."
        }
        confirmLabel="Leave company"
        confirmVariant="destructive"
        onConfirm={() => void handleLeave()}
      />
    </PageShell>
  )
}
