import { useState, type FormEvent } from "react"
import { createFileRoute, Link } from "@tanstack/react-router"
import { TriangleAlert } from "lucide-react"

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/wrappers/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { Field, FieldGroup, FieldLabel } from "@/components/wrappers/field"
import { PasswordInput, PasswordRequirements } from "@/components/wrappers/password-input"
import { toast } from "@/components/wrappers/toast"
import { authClient } from "@/lib/auth-client"
import { passwordError } from "@/contracts/password"

function validateSearch(search: Record<string, unknown>): { token?: string } {
  const token = typeof search.token === "string" ? search.token.slice(0, 512) : undefined
  return token ? { token } : {}
}

export const Route = createFileRoute("/_public/reset-password")({
  validateSearch,
  component: ResetPasswordPage,
})

function ResetPasswordPage() {
  const { token } = Route.useSearch()
  const [done, setDone] = useState(false)
  const [password, setPassword] = useState("")
  const [confirm, setConfirm] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError(null)
    if (!token) {
      setError("This reset link is missing its token. Request a new one from the login page.")
      return
    }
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
      const { error: resetError } = await authClient.resetPassword({
        newPassword: password,
        token,
      })
      if (resetError) throw new Error(resetError.message ?? "Could not reset your password")
      toast.success("Password updated — log in with your new password")
      setDone(true)
      setPending(false)
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : "Could not reset your password"
      setError(message)
      toast.error(message)
      setPending(false)
    }
  }

  if (done) {
    return (
      <div className="mx-auto flex w-full max-w-md flex-col gap-4 px-4 py-16">
        <Card>
          <CardHeader className="items-center text-center">
            <CardTitle>Password updated</CardTitle>
            <CardDescription>Log in with your new password.</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="flex flex-col gap-2">
              <Button asChild className="w-full">
                <Link to="/employer/login">Employer login</Link>
              </Button>
              <Button asChild variant="outline" className="w-full">
                <Link to="/login">Consultant login</Link>
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>
    )
  }

  return (
    <div className="mx-auto flex w-full max-w-md flex-col gap-4 px-4 py-16">
      <Card>
        <CardHeader className="items-center text-center">
          <CardTitle>Set a new password</CardTitle>
          <CardDescription>
            {token
              ? "Choose a new password for your account."
              : "This page needs a reset link from your email. Request a new one from the login page."}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={(event) => void handleSubmit(event)} className="flex flex-col gap-4">
            <FieldGroup>
              <Field name="newPassword">
                <FieldLabel>New password</FieldLabel>
                <PasswordInput
                  value={password}
                  onValueChange={(value) => setPassword(value)}
                  autoComplete="new-password"
                  required
                  disabled={!token}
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
                  disabled={!token}
                />
              </Field>
            </FieldGroup>
            {error ? (
              <Alert variant="destructive">
                <TriangleAlert />
                <AlertTitle>Could not reset your password</AlertTitle>
                <AlertDescription>{error}</AlertDescription>
              </Alert>
            ) : null}
            <Button type="submit" className="w-full" disabled={pending || !token}>
              {pending ? "Please wait…" : "Update password"}
            </Button>
            <p className="text-center text-sm text-muted-foreground">
              Remembered it?{" "}
              <Link to="/login" className="font-medium text-foreground underline underline-offset-4">
                Go to login
              </Link>
            </p>
          </form>
        </CardContent>
      </Card>
    </div>
  )
}