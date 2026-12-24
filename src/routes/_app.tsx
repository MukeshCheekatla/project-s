"use client"

import { Fragment, useEffect, useState } from "react"
import {
  Link,
  Outlet,
  createFileRoute,
  redirect,
  useLocation,
} from "@tanstack/react-router"
import { Bell, Search } from "lucide-react"

import { AppSidebar } from "@/components/app-sidebar"
import { Button } from "@/components/wrappers/button"
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@/components/ui/breadcrumb"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { Spinner } from "@/components/ui/spinner"
import { Separator } from "@/components/wrappers/separator"
import {
  SidebarInset,
  SidebarProvider,
  SidebarTrigger,
} from "@/components/ui/sidebar"
import { breadcrumbForPath, parseProductRole } from "@/features/shell"
import { SignOutButton, ThemeToggle } from "@/features/shell"
import { hasUnreadNotifications } from "@/features/alerts/functions"
import { getMyProfileFn } from "@/features/seeker/functions"
import { getPendingJoinState, type PendingJoinState } from "@/features/tenancy/functions"
import { getTeamContext, listMyTeams } from "@/features/teams/functions"
import { authClient } from "@/lib/auth-client"
import { getSession, getSidebarDefaultOpen } from "@/lib/auth.functions"

/**
 * Shared application shell (dashboard-block pattern): shadcn Sidebar +
 * one header carrying trigger, separator, breadcrumbs, search, theme.
 * Breadcrumbs live here only — never inside page content.
 */
export const Route = createFileRoute("/_app")({
  beforeLoad: async ({ location }) => {
    const session = await getSession().catch(() => null)
    if (!session) throw redirect({ to: "/employer/login", search: { returnTo: location.href } })

    const productRole = parseProductRole(session.user.productRole)
    const user = {
      name: session.user.name || "Project S user",
      email: session.user.email || "",
    }

    const context = await getTeamContext().catch(() => null)
    if (!context) {
      // No membership at all: a pending auto-join signup (account exists,
      // mailbox unverified, domain company profile complete) waits on the
      // verification screen inside the shell instead of bouncing to
      // /onboarding, which itself requires a membership. Everyone else
      // without a team keeps the existing onboarding gate.
      const { pending } = await getPendingJoinState().catch(() => ({
        pending: null,
      }))
      if (pending) {
        return {
          pendingJoin: pending,
          companies: [],
          activeCompanyId: "",
          sidebarDefaultOpen: false,
          productRole,
          user,
        }
      }
      // A claimed or self-created individual account has no company workspace:
      // send it to its own profile instead of the employer onboarding card.
      const { profile } = await getMyProfileFn().catch(() => ({ profile: null }))
      if (profile) throw redirect({ href: "/my-profile" })
      throw redirect({ to: "/onboarding" })
    }
    // Member, but the shared company profile is incomplete: workspace stays closed.
    if (!context.profileComplete) throw redirect({ to: "/onboarding" })

    const [companies, sidebarDefaultOpen] = await Promise.all([
      listMyTeams().catch(() => []),
      getSidebarDefaultOpen(),
    ])
    return {
      pendingJoin: null,
      companies,
      activeCompanyId: context.teamId,
      sidebarDefaultOpen,
      productRole,
      user,
    }
  },
  component: AppLayout,
})

const skipLinkClass =
  "sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-50 focus:inline-flex focus:items-center focus:rounded-md focus:bg-background focus:px-3 focus:py-2 focus:text-sm focus:font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"

function AppLayout() {
  const { pendingJoin, sidebarDefaultOpen, productRole, user, companies, activeCompanyId } =
    Route.useRouteContext()
  const pathname = useLocation({ select: (location) => location.pathname })
  const trail = breadcrumbForPath(pathname)
  const [hasUnread, setHasUnread] = useState(false)
  useEffect(() => {
    let alive = true
    hasUnreadNotifications({ data: {} })
      .then((value) => {
        if (alive) setHasUnread(value)
      })
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [pathname])

  if (pendingJoin) return <PendingJoinScreen pending={pendingJoin} />

  return (
    <SidebarProvider defaultOpen={sidebarDefaultOpen}>
      <AppSidebar
        pathname={pathname}
        productRole={productRole}
        user={user}
        companies={companies}
        activeCompanyId={activeCompanyId}
      />
      <SidebarInset>
        <a href="#main-content" className={skipLinkClass}>
          Skip to content
        </a>
        <header className="flex h-16 shrink-0 items-center gap-2 border-b">
          <div className="flex w-full min-w-0 items-center gap-2 px-4 lg:gap-3 lg:px-6">
            <SidebarTrigger className="-ml-1" />
            <Separator orientation="vertical" className="mx-2 h-6" />
            <Breadcrumb className="min-w-0">
              <BreadcrumbList>
                {trail.map((item, index) => {
                  const isLast = index === trail.length - 1
                  return (
                    <Fragment key={item.label}>
                      <BreadcrumbItem>
                        {isLast || !item.href ? (
                          <BreadcrumbPage>{item.label}</BreadcrumbPage>
                        ) : (
                          <BreadcrumbLink asChild>
                            <Link to={item.href}>{item.label}</Link>
                          </BreadcrumbLink>
                        )}
                      </BreadcrumbItem>
                      {!isLast ? <BreadcrumbSeparator /> : null}
                    </Fragment>
                  )
                })}
              </BreadcrumbList>
            </Breadcrumb>
            <div className="ml-auto flex shrink-0 items-center gap-2">
              <Button asChild variant="outline" size="icon" className="relative">
                <Link to="/alerts" aria-label={hasUnread ? "Alerts, unread notifications" : "Alerts"}>
                  <Bell data-icon="inline-start" />
                  {hasUnread ? (
                    <span className="absolute top-1.5 right-1.5 size-2 rounded-full bg-primary" aria-hidden="true" />
                  ) : null}
                </Link>
              </Button>
              <Button
                type="button"
                variant="outline"
                className="hidden sm:inline-flex"
                onClick={() =>
                  window.dispatchEvent(new CustomEvent("projects:open-palette"))
                }
              >
                <Search data-icon="inline-start" />
                Search
                <kbd className="ml-2 hidden rounded border border-input bg-muted px-1.5 py-0.5 text-xs font-medium lg:inline-flex">
                  Ctrl K
                </kbd>
              </Button>
              <Button
                type="button"
                variant="outline"
                size="icon"
                className="sm:hidden"
                aria-label="Open search"
                onClick={() =>
                  window.dispatchEvent(new CustomEvent("projects:open-palette"))
                }
              >
                <Search data-icon="inline-start" />
              </Button>
              <ThemeToggle />
            </div>
          </div>
        </header>
        <div id="main-content" tabIndex={-1} className="min-w-0 focus:outline-none">
          <Outlet />
        </div>
      </SidebarInset>
    </SidebarProvider>
  )
}

/**
 * Waiting screen for a pending auto-join signup: the account exists, the
 * company profile is complete, but the mailbox is unverified so there is
 * no membership yet. Shown inside the shell in place of the sidebar.
 */
function PendingJoinScreen({
  pending,
}: {
  pending: NonNullable<PendingJoinState["pending"]>
}) {
  const [resendState, setResendState] = useState<
    "idle" | "sending" | "sent" | "error"
  >("idle")
  const [errorMessage, setErrorMessage] = useState<string | null>(null)

  async function resendVerification() {
    setResendState("sending")
    setErrorMessage(null)
    try {
      const { error } = await authClient.sendVerificationEmail({
        email: pending.email,
        callbackURL: "/dashboard",
      })
      if (error) {
        throw new Error(error.message ?? "Could not resend the verification email")
      }
      setResendState("sent")
    } catch (cause) {
      setResendState("error")
      setErrorMessage(
        cause instanceof Error
          ? cause.message
          : "Could not resend the verification email",
      )
    }
  }

  return (
    <main className="flex min-h-svh items-center justify-center bg-background px-4 py-16 text-foreground">
      <Card className="w-full max-w-md">
        <CardHeader>
          <CardTitle>Check your email to join {pending.companyName}</CardTitle>
          <CardDescription>
            {pending.pendingOwner
              ? "Verify your mailbox to claim ownership of the workspace."
              : "Verify your mailbox to finish joining the workspace."}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="flex flex-col gap-4">
            <p className="text-sm text-muted-foreground">
              Check your email at{" "}
              <span className="font-medium text-foreground">{pending.email}</span>{" "}
              and click the verification link to{" "}
              {pending.pendingOwner
                ? "claim ownership of " + pending.companyName
                : "join " + pending.companyName}
              .{" "}
              {pending.pendingOwner
                ? "After verifying, you will complete the company profile to open the workspace."
                : "You will be added to the workspace as a member once your mailbox is verified."}
            </p>
            {resendState === "sent" ? (
              <p className="text-sm text-muted-foreground" role="status">
                Verification email sent to {pending.email}. Check your inbox
                and spam folder.
              </p>
            ) : null}
            {resendState === "error" && errorMessage ? (
              <p className="text-sm text-destructive" role="alert">
                {errorMessage}
              </p>
            ) : null}
            <Button
              type="button"
              className="h-9 w-full"
              disabled={resendState === "sending"}
              onClick={() => void resendVerification()}
            >
              {resendState === "sending" ? (
                <Spinner data-icon="inline-start" />
              ) : null}
              {resendState === "sending"
                ? "Sending…"
                : "Resend verification email"}
            </Button>
            <p className="text-sm text-muted-foreground">
              If the email does not arrive, ask a company admin to invite you
              instead.
            </p>
            <SignOutButton variant="outline" className="h-9 w-full" />
          </div>
        </CardContent>
      </Card>
    </main>
  )
}
