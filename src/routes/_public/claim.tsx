import { useState, type FormEvent } from "react"
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router"
import { Mail, TriangleAlert } from "lucide-react"

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/wrappers/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty"
import { Field, FieldGroup, FieldLabel } from "@/components/wrappers/field"
import { Input } from "@/components/wrappers/input"
import { PasswordInput, PasswordRequirements } from "@/components/wrappers/password-input"
import { toast } from "@/components/wrappers/toast"
import { verifyConsultantClaim } from "@/features/candidates/functions"
import { authClient } from "@/lib/auth-client"
import { passwordError } from "@/contracts/password"

function validateSearch(search: Record<string, unknown>): { token?: string } {
  const token = typeof search.token === "string" ? search.token.slice(0, 512) : undefined
  return token ? { token } : {}
}

export const Route = createFileRoute("/_public/claim")({
  validateSearch,
  component: ClaimPage,
})

function ClaimPage() {
  const { token } = Route.useSearch()
  const navigate = useNavigate()
  const [email, setEmail] = useState("")
  const [password, setPassword] = useState("")
  const [confirm, setConfirm] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError(null)
    const weak = passwordError(password)
    if (weak) {
      setError(weak)
      return
    }
    if (password !== confirm) {
      setError("Passwords do not match")
      return
    }
    setPending(true)
    try {
      await verifyConsultantClaim({ data: { token, email: email.trim(), password } })
      const { error: signInError } = await authClient.signIn.email({ email: email.trim(), password })
      if (signInError) {
        throw new Error(signInError.message ?? "Profile claimed — try logging in with your new password")
      }
      toast.success("Profile claimed — welcome")
      await navigate({ href: "/my-profile" })
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : "Could not claim this profile"
      setError(message)
      toast.error(message)
      setPending(false)
    }
  }

  if (!token) {
    return (
      <div className="mx-auto flex w-full max-w-md flex-col gap-4 px-4 py-16">
        <Empty>
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <Mail />
            </EmptyMedia>
            <EmptyTitle>This link is invalid</EmptyTitle>
            <EmptyDescription>
              This claim link is missing its token or has expired. Ask your recruiter for a new link.
            </EmptyDescription>
          </EmptyHeader>
          <Button type="button" variant="outline" onClick={() => void navigate({ to: "/login" })}>
            Log in
          </Button>
        </Empty>
      </div>
    )
  }

  return (
    <div className="mx-auto flex w-full max-w-md flex-col gap-4 px-4 py-16">
      <Card>
        <CardHeader className="items-center text-center">
          <CardTitle>Claim your consultant profile</CardTitle>
          <CardDescription>
            Confirm the email your recruiter sent this link to, choose a password, and your profile is yours.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={(event) => void handleSubmit(event)} className="flex flex-col gap-4">
            <FieldGroup>
              <Field name="email">
                <FieldLabel>Email</FieldLabel>
                <Input
                  name="email"
                  type="email"
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                />
              </Field>
              <Field name="newPassword">
                <FieldLabel>New password</FieldLabel>
                <PasswordInput
                  value={password}
                  onValueChange={(value) => setPassword(value)}
                  autoComplete="new-password"
                  required
                />
                <PasswordRequirements value={password} />
              </Field>
              <Field name="confirmPassword">
                <FieldLabel>Confirm password</FieldLabel>
                <PasswordInput
                  value={confirm}
                  onValueChange={(value) => setConfirm(value)}
                  autoComplete="new-password"
                  required
                />
              </Field>
            </FieldGroup>
            {error ? (
              <Alert variant="destructive">
                <TriangleAlert />
                <AlertTitle>Could not claim this profile</AlertTitle>
                <AlertDescription>{error}</AlertDescription>
              </Alert>
            ) : null}
            <Button type="submit" className="w-full" disabled={pending}>
              {pending ? "Please wait…" : "Claim profile"}
            </Button>
            <p className="text-center text-sm text-muted-foreground">
              Already have an account?{" "}
              <Link to="/login" className="font-medium text-foreground underline underline-offset-4">
                Log in
              </Link>
            </p>
          </form>
        </CardContent>
      </Card>
    </div>
  )
}
