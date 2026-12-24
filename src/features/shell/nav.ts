import {
  Activity,
  Bell,
  Briefcase,
  Building2,
  CalendarClock,
  ClipboardList,
  CreditCard,
  Home,
  LayoutDashboard,
  Send,
  Sparkles,
  UserCheck,
  UserSearch,
  Users,
  type LucideIcon,
} from "lucide-react"

/**
 * Legacy per-person values on user.productRole. They now name a person's
 * DESK inside the one Employer account (Bench Sales / Technical Recruiting),
 * never a separate product, account or subscription. New employer signups
 * carry null here (all desks); invited teammates get a desk from their invite.
 */
export type ProductRole = "bsr" | "tr"

/** A person's desk inside their employer. Same values as the legacy column. */
export type Desk = ProductRole

export const DESK_LABELS: Record<Desk, string> = {
  bsr: "Bench Sales desk",
  tr: "Technical Recruiting desk",
}

/** Display label for a desk; null means an employer member who works every desk. */
export function deskLabel(role: ProductRole | null): string {
  return role ? DESK_LABELS[role] : "Employer (all desks)"
}

/** Narrow an untrusted session value to a desk, or null when unset (employer = all desks). */
export function parseProductRole(value: unknown): ProductRole | null {
  return value === "bsr" || value === "tr" ? value : null
}

/** Every route the shell links to - one source for sidebar, header, palette. */
export type AppRoute =
  | "/"
  | "/dashboard"
  | "/jobs/manage"
  | "/candidates"
  | "/matches"
  | "/my-jobs"
  | "/applicants"
  | "/my-candidates"
  | "/submissions"
  | "/interviews"
  | "/alerts"
  | "/activity"
  | "/team"
  | "/billing"
  | "/login"

export type NavItem = {
  label: string
  to: AppRoute
  icon: LucideIcon
  search?: Record<string, string>
}

export type NavGroup = {
  label: string
  items: NavItem[]
}

/** The employer overview: team-wide numbers, charts and tables. */
export const WORKSPACE_NAV: NavItem[] = [
  { label: "Dashboard", to: "/dashboard", icon: LayoutDashboard },
]

/** Talent area: candidates, my hotlist and matches. */
export const BENCH_NAV: NavItem[] = [
  {
    label: "Candidates",
    to: "/candidates",
    icon: Users,
    search: { q: "", posted: "any", mode: "any", visa: "" },
  },
  {
    label: "My Candidates",
    to: "/my-candidates",
    icon: UserSearch,
    search: { q: "", availability: "all" },
  },
  {
    label: "Matches",
    to: "/matches",
    icon: Sparkles,
    search: { candidateId: "", requirementId: "", q: "" },
  },
]

/** Hiring area: public jobs and the jobs this employer owns. */
export const RECRUITER_NAV: NavItem[] = [
  {
    label: "Jobs",
    to: "/jobs/manage",
    icon: Briefcase,
    search: { q: "", skills: "", type: "all", mode: "all", location: "", minRate: "" },
  },
  {
    label: "My Jobs",
    to: "/my-jobs",
    icon: ClipboardList,
    search: { q: "", status: "all" },
  },
  { label: "Applicants", to: "/applicants", icon: UserCheck },
]

/** Pipeline pages every desk uses. */
export const SHARED_NAV: NavItem[] = [
  {
    label: "Submissions",
    to: "/submissions",
    icon: Send,
    search: { q: "", status: "all", chain: "all", month: "all" },
  },
  { label: "Interviews", to: "/interviews", icon: CalendarClock },
  { label: "Alerts", to: "/alerts", icon: Bell },
  { label: "Activity", to: "/activity", icon: Activity },
]

/** Company administration. */
export const COMPANY_NAV: NavItem[] = [
  { label: "Team", to: "/team", icon: Building2 },
  { label: "Billing", to: "/billing", icon: CreditCard },
]

/** Desk landing pages, used only as first-time defaults by homeForProductRole. */
export const BENCH_HOME =
  BENCH_NAV.find((item) => item.to === "/my-candidates") ?? BENCH_NAV[0]!
export const RECRUITER_HOME = RECRUITER_NAV[0]!

/** The single home for every employer account, whatever desk the person sits on. */
export const EMPLOYER_HOME: AppRoute = "/dashboard"

/**
 * Landing preference, never a gate: the last desk area used on this device
 * (storedWorkspace) wins; a person's desk is only the first-time default;
 * everyone else lands on the single employer home.
 */
export function homeForProductRole(role: ProductRole | null): AppRoute {
  const preferred = storedWorkspace() ?? role
  if (preferred === "bsr") return BENCH_HOME.to
  if (preferred === "tr") return RECRUITER_HOME.to
  return EMPLOYER_HOME
}

/**
 * Employer sidebar groups. One account type only: every member sees the
 * whole workspace — post jobs, upload the hotlist, search talent,
 * work the pipeline. A person's desk (bsr/tr) is a label for their work,
 * never a gate on nav, landing page or subscription.
 */
export function workspaceNavGroups(_role: ProductRole | null): NavGroup[] {
  return [
    ...(WORKSPACE_NAV.length > 0 ? [{ label: "Employer", items: WORKSPACE_NAV }] : []),
    { label: "Talent", items: BENCH_NAV },
    { label: "Hiring", items: RECRUITER_NAV },
    { label: "Pipeline", items: SHARED_NAV },
    { label: "Company", items: COMPANY_NAV },
  ]
}

/**
 * Which desk area a URL belongs to (legacy helper; the single employer
 * workspace has no app switcher to keep in sync anymore).
 */
export function workspaceForPath(pathname: string): ProductRole | null {
  const path = pathname.replace(/\/+$/, "") || "/"
  if (BENCH_NAV.some((item) => path === item.to || path.startsWith(item.to + "/"))) {
    return "bsr"
  }
  if (
    RECRUITER_NAV.some((item) => path === item.to || path.startsWith(item.to + "/"))
  ) {
    return "tr"
  }
  return null
}

/** Last desk area visited on this device; wins as the landing preference (see homeForProductRole). */
export const WORKSPACE_STORAGE_KEY = "projects-workspace"

export function storedWorkspace(): ProductRole | null {
  try {
    return parseProductRole(window.localStorage.getItem(WORKSPACE_STORAGE_KEY))
  } catch {
    return null
  }
}

export function rememberWorkspace(role: ProductRole): void {
  try {
    window.localStorage.setItem(WORKSPACE_STORAGE_KEY, role)
  } catch {
    // Storage unavailable (SSR/private mode): visiting still works.
  }
}

/** Subtitle under the brand in the sidebar header: one employer, one workspace. */
export function workspaceLabel(_role: ProductRole | null): string {
  return "Employer workspace"
}

export const HOME_NAV_ITEM: NavItem = { label: "Home", to: "/", icon: Home }

export type Crumb = { label: string; href?: AppRoute }

/** Breadcrumb trail for the shared app header (never rendered in page content). */
export function breadcrumbForPath(pathname: string): Crumb[] {
  const path = pathname.replace(/\/+$/, "") || "/"
  const root: Crumb = { label: "Project S", href: "/" }
  if (path === "/dashboard") return [root, { label: "Dashboard" }]
  if (path === "/candidates") return [root, { label: "Talent" }, { label: "Candidates" }]
  if (path === "/my-candidates") return [root, { label: "Talent" }, { label: "My Candidates" }]
  if (path === "/matches") return [root, { label: "Talent" }, { label: "Matches" }]
  if (path === "/jobs/manage") return [root, { label: "Jobs" }]
  if (path.startsWith("/candidates/")) {
    return [root, { label: "Talent" }, { label: "Candidates", href: "/candidates" }, { label: "Profile" }]
  }
  if (path === "/my-jobs") return [root, { label: "Hiring" }, { label: "My Jobs" }]
  if (path === "/applicants") return [root, { label: "Hiring" }, { label: "Applicants" }]
  if (path === "/submissions") return [root, { label: "Submissions" }]
  if (path === "/interviews") return [root, { label: "Interviews" }]
  if (path === "/activity") return [root, { label: "Activity" }]
  if (path === "/alerts") return [root, { label: "Alerts" }]
  if (path === "/team") return [root, { label: "Team" }]
  if (path === "/billing") return [root, { label: "Billing" }]
  if (path.startsWith("/jobs/")) {
    return [root, { label: "Jobs", href: "/jobs/manage" }, { label: "Detail" }]
  }
  return [root]
}
