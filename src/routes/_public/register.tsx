import { useEffect, useState, type FormEvent } from "react"
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router"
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
import { Input } from "@/components/wrappers/input"
import { PasswordInput, PasswordRequirements } from "@/components/wrappers/password-input"
import { Spinner } from "@/components/ui/spinner"
import { toast } from "@/components/wrappers/toast"
import { clearAuthDraft, readAuthDraft, redirectIfAuthed, writeAuthDraft } from "@/features/shell"
import { registerIndividualFn } from "@/features/seeker/functions"
import { authClient } from "@/lib/auth-client"
import { passwordError } from "@/contracts/password"

export const Route = createFileRoute("/_public/register")({
  beforeLoad: async () => {
    await redirectIfAuthed()
  },
  head: () => ({
    meta: [
      { title: "Create consultant account | Project S" },
      {
        name: "description",
        content:
          "Create a free consultant account on Project S, build your profile and apply to open jobs.",
      },
    ],
  }),
  component: RegisterConsultantPage,
})

function RegisterConsultantPage() {
  const navigate = useNavigate()
  const [firstName, setFirstName] = useState("")
  const [lastName, setLastName] = useState("")
  const [title, setTitle] = useState("")
  const [email, setEmail] = useState("")
  const [password, setPassword] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)
  const [draftReady, setDraftReady] = useState(false)

  // Restore typed details when the visitor switches between signup and login.
  useEffect(() => {
    const draft = readAuthDraft()
    if (draft.firstName) setFirstName(draft.firstName)
    if (draft.lastName) setLastName(draft.lastName)
    if (draft.title) setTitle(draft.title)
    if (draft.email) setEmail(draft.email)
    setDraftReady(true)
  }, [])

  useEffect(() => {
    if (!draftReady) return
    writeAuthDraft({ firstName, lastName, title, email })
  }, [draftReady, firstName, lastName, title, email])

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError(null)
    setPending(true)
    try {
      const weak = passwordError(password)
      if (weak) throw new Error(weak)
      const trimmedEmail = email.trim()
      await registerIndividualFn({
        data: { firstName, lastName, email: trimmedEmail, password, title },
      })
      const { error: signInError } = await authClient.signIn.email({
        email: trimmedEmail,
        password,
      })
      if (signInError) {
        throw new Error(signInError.message ?? "Account created — log in with your email and password")
      }
      clearAuthDraft()
      toast.success("Account created — welcome to Project S")
      await navigate({ href: "/my-profile" })
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : "Could not create your account"
      setError(message)
      toast.error(message)
      setPending(false)
    }
  }

  return (
    <div className="mx-auto flex w-full max-w-md flex-col gap-4 px-4 py-16">
      <Card>
        <CardHeader className="items-center text-center">
          <CardTitle>Create account</CardTitle>
          <CardDescription>
            It is free. Build your profile once and apply to open jobs.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={(event) => void handleSubmit(event)} className="flex flex-col gap-4">
            <FieldGroup>
              <div className="grid grid-cols-2 gap-3">
                <Field name="firstName">
                  <FieldLabel>First name</FieldLabel>
                  <Input
                    name="firstName"
                    autoComplete="given-name"
                    value={firstName}
                    onChange={(e) => setFirstName(e.target.value)}
                    required
                  />
                </Field>
                <Field name="lastName">
                  <FieldLabel>Last name</FieldLabel>
                  <Input
                    name="lastName"
                    autoComplete="family-name"
                    value={lastName}
                    onChange={(e) => setLastName(e.target.value)}
                    required
                  />
                </Field>
              </div>
              <Field name="title">
                <FieldLabel>Job title</FieldLabel>
                <Input
                  name="title"
                  autoComplete="organization-title"
                  placeholder="e.g. Java Developer"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  required
                />
              </Field>
              <Field name="email">
                <FieldLabel>Email</FieldLabel>
                <Input
                  name="email"
                  type="email"
                  autoComplete="email"
                  spellCheck={false}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                />
              </Field>
              <Field name="password">
                <FieldLabel>Password</FieldLabel>
                <PasswordInput
                  value={password}
                  onValueChange={(value) => setPassword(value)}
                  autoComplete="new-password"
                  minLength={8}
                  required
                />
                <PasswordRequirements value={password} />
              </Field>
              {error ? (
                <Alert variant="destructive">
                  <TriangleAlert />
                  <AlertTitle>Could not continue</AlertTitle>
                  <AlertDescription>{error}</AlertDescription>
                </Alert>
              ) : null}
              <Button type="submit" className="w-full" disabled={pending}>
                {pending ? <Spinner data-icon="inline-start" /> : null}
                {pending ? "Creating account…" : "Create account"}
              </Button>
              <div className="flex flex-col items-center gap-1 text-center text-sm text-muted-foreground">
                <p>
                  Already have an account?{" "}
                  <Link to="/login" className="font-medium text-foreground underline underline-offset-4">
                    Log in
                  </Link>
                </p>
              </div>
            </FieldGroup>
          </form>
        </CardContent>
      </Card>
    </div>
  )
}
