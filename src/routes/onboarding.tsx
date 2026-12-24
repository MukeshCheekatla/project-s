import { useState, type FormEvent } from "react"
import { createFileRoute, redirect, useNavigate, useRouter } from "@tanstack/react-router"
import { TriangleAlert } from "lucide-react"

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
import { toast } from "@/components/wrappers/toast"
import { getMyProfileFn } from "@/features/seeker/functions"
import { SignOutButton } from "@/features/shell"
import { getPendingJoinState } from "@/features/tenancy/functions"
import { getTeamContext, updateCompanyProfile } from "@/features/teams/functions"
import { getSession } from "@/lib/auth.functions"

/** One employer home for every account, whatever desk the person sits on. */
function goEmployerHome(): never {
  throw redirect({ href: "/dashboard" })
}

/**
 * Standalone company profile completion screen. It sits outside the _app shell,
 * so the workspace gate cannot block it and sign-out is always available.
 */
export const Route = createFileRoute("/onboarding")({
  beforeLoad: async () => {
    const session = await getSession().catch(() => null)
    if (!session) throw redirect({ to: "/employer/login" })

    const context = await getTeamContext().catch(() => null)
    if (!context) {
      // Pending auto-join signup (no membership yet, mailbox unverified):
      // wait on the shell's verification screen instead of flashing the
      // no-company card below. Mirrors the _app gate.
      const { pending } = await getPendingJoinState().catch(() => ({
        pending: null,
      }))
      if (pending) throw redirect({ href: "/dashboard" })
      // A claimed or self-created individual account has no company onboarding.
      const { profile } = await getMyProfileFn().catch(() => ({ profile: null }))
      if (profile) throw redirect({ href: "/my-profile" })
    }
    if (context?.profileComplete) goEmployerHome()

    return {
      context,
      user: {
        name: session.user.name || "Project S user",
        email: session.user.email || "",
      },
    }
  },
  component: OnboardingPage,
})

function OnboardingPage() {
  const { context, user } = Route.useRouteContext()
  const navigate = useNavigate()
  const router = useRouter()
  const [websiteUrl, setWebsiteUrl] = useState(context?.websiteUrl ?? "")
  const [linkedinUrl, setLinkedinUrl] = useState(context?.linkedinUrl ?? "")
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError(null)
    setPending(true)
    try {
      await updateCompanyProfile({ data: { websiteUrl, linkedinUrl } })
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : "Could not save the company profile"
      setError(message)
      toast.error(message)
      setPending(false)
      return
    }
    toast.success("Company profile saved")
    setPending(false)
    await router.invalidate()
    await navigate({ href: "/dashboard" })
  }

  return (
    <main className="flex min-h-svh items-center justify-center bg-background px-4 py-16 text-foreground">
      {context ? (
        <Card className="w-full max-w-md">
          <CardHeader>
            <CardTitle>Complete your company profile</CardTitle>
            <CardDescription>
              One profile for the whole company. Partners see these details, and every member
              shares them.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="flex flex-col gap-6">
              <div className="flex flex-col gap-1 rounded-lg border bg-muted/40 px-3 py-2">
                <span className="text-sm font-medium">{context.teamName}</span>
                <span className="text-sm text-muted-foreground">{user.email}</span>
              </div>
              <form onSubmit={handleSubmit} className="flex flex-col gap-4">
                <div className="flex flex-col gap-1">
                  <Label htmlFor="onboarding-website">Company website</Label>
                  <Input
                    id="onboarding-website"
                    type="text"
                    inputMode="url"
                    autoComplete="url"
                    spellCheck={false}
                    placeholder="https://acme.com"
                    value={websiteUrl}
                    onChange={(event) => setWebsiteUrl(event.target.value)}
                    required
                  />
                </div>
                <div className="flex flex-col gap-1">
                  <Label htmlFor="onboarding-linkedin">Company LinkedIn</Label>
                  <Input
                    id="onboarding-linkedin"
                    type="text"
                    inputMode="url"
                    autoComplete="url"
                    spellCheck={false}
                    placeholder="https://www.linkedin.com/company/acme"
                    value={linkedinUrl}
                    onChange={(event) => setLinkedinUrl(event.target.value)}
                    required
                  />
                </div>
                {error ? (
                  <Alert variant="destructive">
                    <TriangleAlert />
                    <AlertTitle>Could not save the profile</AlertTitle>
                    <AlertDescription>{error}</AlertDescription>
                  </Alert>
                ) : null}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <SignOutButton variant="ghost" />
                  <Button type="submit" disabled={pending}>
                    {pending ? <Spinner data-icon="inline-start" /> : null}
                    {pending ? "Saving…" : "Save and continue"}
                  </Button>
                </div>
              </form>
            </div>
          </CardContent>
        </Card>
      ) : (
        <Card className="w-full max-w-md">
          <CardHeader>
            <CardTitle>Your account is not part of a company yet.</CardTitle>
            <CardDescription>
              Use a company email when signing up, or ask a company admin for an invite.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <SignOutButton />
          </CardContent>
        </Card>
      )}
    </main>
  )
}
