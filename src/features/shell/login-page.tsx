import { useEffect, useState, type FormEvent } from "react"
import { Link, redirect, useNavigate } from "@tanstack/react-router"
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
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/wrappers/field"
import { Input } from "@/components/wrappers/input"
import { PasswordInput, PasswordRequirements } from "@/components/wrappers/password-input"
import { SelectField } from "@/components/wrappers/select"
import { Spinner } from "@/components/ui/spinner"
import { toast } from "@/components/wrappers/toast"
import { authClient } from "@/lib/auth-client"
import { getSession } from "@/lib/auth.functions"
import { passwordError } from "@/contracts/password"
import { getMyProfileFn } from "@/features/seeker/functions"
import { isCompanyEmail } from "@/features/tenancy"
import { getPendingJoinState } from "@/features/tenancy/functions"
import { getTeamContext } from "@/features/teams/functions"
import { clearAuthDraft, readAuthDraft, writeAuthDraft } from "./auth-draft"
import { postSignupTarget, safeReturnTo } from "./return-to"

export type LoginAccount = "employer" | "individual"

const COPY: Record<LoginAccount, Record<"sign-in", { title: string; description: string }> & {
  "sign-up"?: { title: string; description: string }
}> = {
  employer: {
    "sign-in": {
      title: "Employer login",
      description: "For bench sales recruiters and technical recruiters.",
    },
    "sign-up": {
      title: "Create employer account",
      description: "One account for your whole company. Use your company email, not a personal inbox.",
    },
  },
  individual: {
    "sign-in": {
      title: "Consultant login",
      description: "For consultants and job seekers.",
    },
  },
}

const WORK_ROLES = [
  { value: "bsr", label: "Bench Sales Recruiter" },
  { value: "tr", label: "Technical Recruiter" },
]

type LoginPageProps =
  | { mode: "sign-in"; account?: LoginAccount; returnTo?: string }
  | { mode: "sign-up"; account?: "employer"; returnTo?: string }

/**
 * One simple form for both account kinds. The employer sign-up also asks
 * for the person's work type (bench sales recruiter or technical recruiter)
 * and stores it on the user as their desk.
 */
export function LoginPage({ mode, returnTo, ...rest }: LoginPageProps) {
  const account: LoginAccount = rest.account ?? "employer"
  const navigate = useNavigate()
  const [firstName, setFirstName] = useState("")
  const [lastName, setLastName] = useState("")
  const [workRole, setWorkRole] = useState<string | null>(null)
  const [email, setEmail] = useState("")
  const [password, setPassword] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)
  const [draftReady, setDraftReady] = useState(false)
  const copy = COPY[account][mode] ?? COPY.employer["sign-up"]!

  // Restore typed details when the visitor switches between signup and login.
  useEffect(() => {
    const draft = readAuthDraft()
    if (draft.firstName) setFirstName(draft.firstName)
    if (draft.lastName) setLastName(draft.lastName)
    if (draft.workRole) setWorkRole(draft.workRole)
    if (draft.email) setEmail(draft.email)
    setDraftReady(true)
  }, [])

  useEffect(() => {
    if (!draftReady) return
    writeAuthDraft({ firstName, lastName, workRole: workRole ?? "", email })
  }, [draftReady, firstName, lastName, workRole, email])

  const companyEmailProblem =
    mode === "sign-up" && email.trim() !== "" && !isCompanyEmail(email) ? "Use your company email, not a personal mailbox." : null

  async function handleForgotPassword() {
    if (!email.trim()) {
      toast.error("Enter your email first, then tap Forgot password")
      return
    }
    try {
      const { error: resetError } = await authClient.requestPasswordReset({
        email: email.trim(),
        redirectTo: window.location.origin + "/reset-password",
      })
      if (resetError) throw new Error(resetError.message ?? "Could not send the reset email")
      toast.success("Password reset email sent — check your inbox")
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : "Could not send the reset email")
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError(null)
    setPending(true)
    try {
      if (mode === "sign-in") {
        const { error: signInError } = await authClient.signIn.email({ email, password })
        if (signInError) throw new Error(signInError.message ?? "Sign in failed")
        if (account === "individual") {
          const { profile } = await getMyProfileFn().catch(() => ({ profile: null }))
          if (!profile) {
            await authClient.signOut()
            throw new Error("This email is not a consultant account. Use the employer login instead.")
          }
            clearAuthDraft()
            toast.success("Welcome back")
            const next = safeReturnTo(returnTo)
            await navigate({ href: next ?? "/my-profile" })
            return
        }
        const context = await getTeamContext().catch(() => null)
        if (!context) {
          const { pending: pendingJoin } = await getPendingJoinState().catch(() => ({
            pending: null,
          }))
          if (!pendingJoin) {
            const { profile } = await getMyProfileFn().catch(() => ({ profile: null }))
            if (profile) {
              await authClient.signOut()
              throw new Error("This is a consultant account. Use the consultant login instead.")
            }
          }
        }
        clearAuthDraft()
        toast.success("Welcome back")
        const next = safeReturnTo(returnTo)
        await navigate({ href: next ?? "/dashboard" })
        return
      }

      if (!isCompanyEmail(email)) {
        throw new Error("Use your company email, not a personal mailbox")
      }
      if (!workRole) {
        throw new Error("Choose your work: bench sales recruiter or technical recruiter")
      }
      const weak = passwordError(password)
      if (weak) throw new Error(weak)

      const signUp = authClient.signUp.email as unknown as (
        input: Record<string, unknown>,
      ) => Promise<{ error: { message?: string } | null }>
      const { error: signUpError } = await signUp({
        name: (firstName.trim() + " " + lastName.trim()).trim(),
        email,
        password,
        productRole: workRole,
      })
      if (signUpError) throw new Error(signUpError.message ?? "Sign up failed")
      clearAuthDraft()
      toast.success("Account created — welcome to Project S")
      const { pending: pendingJoin } = await getPendingJoinState().catch(() => ({
        pending: null,
      }))
      if (postSignupTarget(pendingJoin !== null) === "/dashboard") {
        await navigate({ href: "/dashboard" })
      } else {
        await navigate({ to: "/onboarding" })
      }
    } catch (cause) {
      const message =
        cause instanceof Error
          ? cause.message
          : mode === "sign-in"
            ? "Could not log you in. Check your email and password and try again."
            : "Could not create your account. Check your details and try again."
      setError(message)
      toast.error(message)
      setPending(false)
    }
  }

  return (
    <div className="mx-auto flex w-full max-w-md flex-col gap-4 px-4 py-16">
      <Card>
        <CardHeader className="items-center text-center">
          <CardTitle>{copy.title}</CardTitle>
          <CardDescription>{copy.description}</CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSubmit} className="flex flex-col gap-4">
            <FieldGroup>
              {mode === "sign-up" ? (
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
              ) : null}
              {mode === "sign-up" ? (
                <Field name="workRole">
                  <SelectField
                    label="I work as"
                    name="productRole"
                    value={workRole}
                    placeholder="Choose one"
                    options={WORK_ROLES}
                    onValueChange={(value) => setWorkRole(value)}
                  />
                </Field>
              ) : null}
              <Field name="email">
                <FieldLabel>{mode === "sign-up" ? "Company email" : "Email"}</FieldLabel>
                <Input
                  name="email"
                  type="email"
                  autoComplete="email"
                  spellCheck={false}
                  placeholder={mode === "sign-up" ? "you@company.com" : "you@example.com"}
                  aria-invalid={companyEmailProblem ? true : undefined}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                />
                {mode === "sign-up" ? (
                  companyEmailProblem ? (
                    <FieldError>{companyEmailProblem}</FieldError>
                  ) : (
                    <FieldDescription>
                      Use your company email. Personal emails like Gmail, Yahoo or Outlook are not accepted.
                    </FieldDescription>
                  )
                ) : null}
              </Field>
              <Field name="password">
                <div className="flex items-center justify-between gap-2">
                  <FieldLabel>Password</FieldLabel>
                  {mode === "sign-in" ? (
                    <Button
                      type="button"
                      variant="link"
                      className="h-auto p-0 text-sm text-muted-foreground"
                      onClick={() => void handleForgotPassword()}
                    >
                      Forgot password?
                    </Button>
                  ) : null}
                </div>
                <PasswordInput
                  value={password}
                  onValueChange={(value) => setPassword(value)}
                  autoComplete={mode === "sign-in" ? "current-password" : "new-password"}
                  required
                />
                {mode === "sign-up" ? <PasswordRequirements value={password} /> : null}
              </Field>
            </FieldGroup>
            {error ? (
              <Alert variant="destructive">
                <TriangleAlert />
                <AlertTitle>Could not continue</AlertTitle>
                <AlertDescription>{error}</AlertDescription>
              </Alert>
            ) : null}
            <Button type="submit" className="w-full" disabled={pending}>
              {pending ? <Spinner data-icon="inline-start" /> : null}
              {pending
                ? mode === "sign-in"
                  ? "Signing in…"
                  : "Creating account…"
                : mode === "sign-in"
                  ? "Log in"
                  : "Create account"}
            </Button>
            <p className="text-center text-sm text-muted-foreground">
              {mode === "sign-in" ? (
                <>
                  New here?{" "}
                  <Link
                    to={account === "individual" ? "/register" : "/employer/signup"}
                    search={account === "individual" ? {} : { returnTo }}
                    className="font-medium text-foreground underline underline-offset-4"
                  >
                    Create account
                  </Link>
                </>
              ) : (
                <>
                  Already have an account?{" "}
                  <Link
                    to="/employer/login"
                    search={{ returnTo }}
                    className="font-medium text-foreground underline underline-offset-4"
                  >
                    Log in
                  </Link>
                </>
              )}
            </p>
          </form>
        </CardContent>
      </Card>
    </div>
  )
}

/**
 * Auth pages call this from beforeLoad: an already-signed-in visitor goes
 * straight to their workspace home instead of sitting on the form.
 */
export async function redirectIfAuthed(returnTo?: string) {
  const session = await getSession().catch(() => null)
  if (!session?.user) return
  const next = safeReturnTo(returnTo)
  if (next) throw redirect({ href: next })
  const context = await getTeamContext().catch(() => null)
  if (!context) {
    const { profile } = await getMyProfileFn().catch(() => ({ profile: null }))
    if (profile) throw redirect({ href: "/my-profile" })
  }
  if (!context?.profileComplete) throw redirect({ to: "/onboarding" })
  throw redirect({ href: "/dashboard" })
}
