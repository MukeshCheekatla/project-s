import { useState, type FormEvent } from "react"
import { createFileRoute, useNavigate } from "@tanstack/react-router"
import { CircleAlert, MailCheck, TriangleAlert } from "lucide-react"

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { Spinner } from "@/components/ui/spinner"
import { Button } from "@/components/wrappers/button"
import { Input } from "@/components/wrappers/input"
import { Label } from "@/components/wrappers/label"
import { PasswordInput, PasswordRequirements } from "@/components/wrappers/password-input"
import { toast } from "@/components/wrappers/toast"
import { DEFAULT_REQUIREMENT_FILTERS } from "@/features/public-requirements/functions"
import { SignOutButton } from "@/features/shell"
import { PRODUCT_ROLE_LABELS, type InvitationProductRole } from "@/features/teams"
import { acceptInvitation, getInvitationPreview, joinInvitation } from "@/features/teams/functions"
import { authClient } from "@/lib/auth-client"
import { getSession } from "@/lib/auth.functions"
import { passwordError } from "@/contracts/password"

/**
 * Public accept page. The token in the path is the capability: the team, the
 * email and the persona all come from the invitation row, never from the form.
 * No third-party assets, and a no-referrer policy keeps the token out of
 * outbound Referer headers.
 */
export const Route = createFileRoute("/_public/invite/$token")({
  head: () => ({
    meta: [{ name: "referrer", content: "no-referrer" }],
  }),
  loader: async ({ params }) => {
    const [preview, session] = await Promise.all([
      getInvitationPreview({ data: { token: params.token } }),
      getSession().catch(() => null),
    ])
    return {
      preview,
      viewer: session?.user
        ? { email: session.user.email, name: session.user.name ?? "" }
        : null,
    }
  },
  component: InvitePage,
})

const expiresFormat = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
})

function sameEmail(a: string, b: string): boolean {
  return a.trim().toLowerCase() === b.trim().toLowerCase()
}

function InvitePage() {
  const { token } = Route.useParams()
  const { preview, viewer } = Route.useLoaderData()
  const navigate = useNavigate()

  const [firstName, setFirstName] = useState("")
  const [lastName, setLastName] = useState("")
  const [password, setPassword] = useState("")
  const [linkedin, setLinkedin] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [pending, setPending] = useState(false)

  const matchingViewer =
    viewer && preview.email ? sameEmail(viewer.email, preview.email) : false
  const otherViewer = viewer && preview.email ? !matchingViewer : false

  function homeTarget(role: InvitationProductRole) {
    if (role === "bsr") {
      return {
        to: "/my-candidates" as const,
        search: { q: "", availability: "all" as const, page: 1, pageSize: 20, sort: "position.asc" },
      }
    }
    return {
      to: "/jobs/manage" as const,
      search: { ...DEFAULT_REQUIREMENT_FILTERS, page: 1, pageSize: 20, sort: "publishedAt.desc" },
    }
  }

  async function goHome(role: InvitationProductRole) {
    const target = homeTarget(role)
    if (target.to === "/my-candidates") {
      await navigate({ to: "/my-candidates", search: target.search })
    } else {
      await navigate({ to: "/jobs/manage", search: target.search })
    }
  }

  async function handleJoin() {
    setError(null)
    setPending(true)
    try {
      await joinInvitation({ data: { token } })
      toast.success("Joined " + (preview.teamName ?? "the company"))
      await goHome(preview.productRole ?? "tr")
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not join this company")
      setPending(false)
    }
  }

  async function handleAccept(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError(null)
    setNotice(null)
    const weak = passwordError(password)
    if (weak) {
      setError(weak)
      return
    }
    setPending(true)
    try {
      const result = await acceptInvitation({
        data: { token, firstName, lastName, password, linkedin },
      })
      const { error: signInError } = await authClient.signIn.email({
        email: result.email,
        password,
      })
      if (signInError) {
        setNotice("Account created. Log in.")
        setPending(false)
        return
      }
      toast.success("Welcome to " + result.teamName)
      await goHome(result.productRole)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not accept this invite")
      setPending(false)
    }
  }

  return (
    <div className="mx-auto flex w-full max-w-md flex-col gap-4 px-4 py-16">
      <Card>
        <CardHeader className="items-center text-center">
          <CardTitle>
            {preview.state === "valid" && preview.teamName
              ? "Join " + preview.teamName
              : preview.state === "used"
                ? "Invite already used"
                : preview.state === "expired"
                  ? "Invite expired"
                  : preview.state === "revoked"
                    ? "Invite revoked"
                    : "Invalid invite"}
          </CardTitle>
          <CardDescription>
            {preview.state === "valid" && preview.productRole
              ? "You were invited as " + PRODUCT_ROLE_LABELS[preview.productRole] + "."
              : "Project S is a C2C staffing workspace."}
          </CardDescription>
        </CardHeader>
        <CardContent>
          {preview.state === "valid" && preview.email ? (
            <div className="flex flex-col gap-6">
              {matchingViewer ? (
                <div className="flex flex-col gap-4">
                  <Alert>
                    <MailCheck />
                    <AlertTitle>You're signed in as {viewer?.email}</AlertTitle>
                    <AlertDescription>
                      Join {preview.teamName} with this account. No new account is created.
                    </AlertDescription>
                  </Alert>
                  <Button type="button" onClick={() => void handleJoin()} disabled={pending}>
                    {pending ? <Spinner data-icon="inline-start" /> : null}
                    {pending ? "Joining…" : "Join " + preview.teamName}
                  </Button>
                </div>
              ) : otherViewer ? (
                <div className="flex flex-col gap-4">
                  <Alert>
                    <CircleAlert />
                    <AlertTitle>You're signed in as {viewer?.email}</AlertTitle>
                    <AlertDescription>
                      This invite was sent to {preview.email}. Sign out and sign in with that
                      email to accept it.
                    </AlertDescription>
                  </Alert>
                  <SignOutButton />
                </div>
              ) : (
                <form onSubmit={handleAccept} className="flex flex-col gap-4">
                  <div className="flex flex-col gap-1">
                    <Label htmlFor="invite-email">Email</Label>
                    <Input id="invite-email" type="email" value={preview.email} disabled readOnly />
                    <p className="text-xs text-muted-foreground">
                      This email came with your invite and can't be changed.
                    </p>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div className="flex flex-col gap-1">
                      <Label htmlFor="invite-first-name">First name</Label>
                      <Input
                        id="invite-first-name"
                        autoComplete="given-name"
                        value={firstName}
                        onChange={(event) => setFirstName(event.target.value)}
                        required
                      />
                    </div>
                    <div className="flex flex-col gap-1">
                      <Label htmlFor="invite-last-name">Last name</Label>
                      <Input
                        id="invite-last-name"
                        autoComplete="family-name"
                        value={lastName}
                        onChange={(event) => setLastName(event.target.value)}
                        required
                      />
                    </div>
                  </div>
                  <div className="flex flex-col gap-1">
                    <Label htmlFor="invite-password">Password</Label>
                    <PasswordInput
                      id="invite-password"
                      value={password}
                      onValueChange={(value) => setPassword(value)}
                      autoComplete="new-password"
                      required
                    />
                    <PasswordRequirements value={password} />
                  </div>
                  <div className="flex flex-col gap-1">
                    <Label htmlFor="invite-linkedin">LinkedIn (optional)</Label>
                    <Input
                      id="invite-linkedin"
                      type="url"
                      autoComplete="url"
                      placeholder="https://www.linkedin.com/in/you"
                      maxLength={200}
                      value={linkedin}
                      onChange={(event) => setLinkedin(event.target.value)}
                    />
                  </div>
                  {error ? (
                    <Alert variant="destructive">
                      <TriangleAlert />
                      <AlertTitle>Could not accept the invite</AlertTitle>
                      <AlertDescription>{error}</AlertDescription>
                    </Alert>
                  ) : null}
                  {notice ? (
                    <Alert>
                      <MailCheck />
                      <AlertTitle>{notice}</AlertTitle>
                      <AlertDescription>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => void navigate({ to: "/employer/login" })}
                        >
                          Go to login
                        </Button>
                      </AlertDescription>
                    </Alert>
                  ) : null}
                  <Button type="submit" className="w-full" disabled={pending}>
                    {pending ? <Spinner data-icon="inline-start" /> : null}
                    {pending ? "Creating your account…" : "Create account and join"}
                  </Button>
                </form>
              )}
            </div>
          ) : (
            <div className="flex flex-col gap-4">
              <Alert variant={preview.state === "invalid" ? "destructive" : "default"}>
                <TriangleAlert />
                <AlertTitle>
                  {preview.state === "expired"
                    ? "This invite expired"
                    : preview.state === "revoked"
                      ? "This invite was revoked"
                      : preview.state === "used"
                        ? "This invite was already used"
                        : "This invite link is not valid"}
                </AlertTitle>
                <AlertDescription>
                  {preview.state === "expired" && preview.expiresAt
                    ? "This invite expired on " +
                      expiresFormat.format(new Date(preview.expiresAt)) +
                      ". Ask your manager to resend it."
                    : preview.state === "revoked"
                      ? "Ask your manager for a new invite."
                      : preview.state === "used"
                        ? "Log in with the account that accepted it."
                        : "Check the link, or ask your manager for a new invite."}
                </AlertDescription>
              </Alert>
              {preview.state === "used" ? (
                <Button type="button" variant="outline" onClick={() => void navigate({ to: "/employer/login" })}>
                  Log in
                </Button>
              ) : null}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
