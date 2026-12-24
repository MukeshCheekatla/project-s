import { Link } from "@tanstack/react-router"

const EXPLORE_LINKS = [
  { label: "Jobs", to: "/jobs" as const, search: {} },
  { label: "Consultants", to: "/all-candidates" as const, search: {} },
  { label: "Pricing", to: "/pricing" as const },
  { label: "Docs", to: "/docs" as const },
]

const COMPANY_LINKS = [
  { label: "About", to: "/about" as const },
  { label: "Contact", to: "/contact" as const },
]

const LEGAL_LINKS = [
  { label: "Terms of use", to: "/terms" as const },
  { label: "Privacy", to: "/privacy" as const },
]

const ANON_WORKSPACE_LINKS = [
  { label: "Employer login", to: "/employer/login" as const },
  { label: "Consultant login", to: "/login" as const },
  { label: "Create consultant account", to: "/register" as const },
  { label: "Create employer account", to: "/employer/signup" as const },
]

const AUTHED_WORKSPACE_LINKS = [
  { label: "Dashboard", to: "/dashboard" as const },
  { label: "Team", to: "/team" as const },
  { label: "Billing", to: "/billing" as const },
]

type FooterLink = { label: string; to: string; search?: Record<string, string | number> }

function FooterNav({ heading, links }: { heading: string; links: readonly FooterLink[] }) {
  return (
    <nav aria-label={heading} className="flex flex-col gap-2">
      <p className="text-sm font-semibold">{heading}</p>
      {links.map((link) => (
        <Link
          key={link.label}
          to={link.to}
          search={link.search}
          className="w-fit rounded-md text-sm text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          {link.label}
        </Link>
      ))}
    </nav>
  )
}

export function SiteFooter({ isAuthed = false }: { isAuthed?: boolean }) {
  const year = new Date().getFullYear()
  return (
    <footer className="border-t">
      <div className="mx-auto grid max-w-7xl gap-8 px-4 py-10 sm:grid-cols-2 sm:px-6 lg:grid-cols-6">
        <div className="flex flex-col gap-2 sm:col-span-2">
          <p className="text-sm font-semibold">Project S</p>
          <p className="max-w-xs text-sm text-pretty text-muted-foreground">
            One Employer account for C2C staffing firms: post jobs, upload
            your hotlist, search talent, and track submissions and
            interviews in one workspace.
          </p>
          <p className="max-w-xs text-xs text-pretty text-muted-foreground">
            RTR, submissions and placements stay by email — Project S
            records the workspace work, it never sends submissions.
          </p>
        </div>
        <FooterNav heading="Explore" links={EXPLORE_LINKS} />
        <FooterNav heading="Workspace" links={isAuthed ? AUTHED_WORKSPACE_LINKS : ANON_WORKSPACE_LINKS} />
        <FooterNav heading="Company" links={COMPANY_LINKS} />
        <div className="flex flex-col gap-2">
          <FooterNav heading="Legal" links={LEGAL_LINKS} />
          <nav aria-label="Developers" className="mt-2 flex flex-col gap-2">
            <p className="text-sm font-semibold">Developers</p>
            <a
              href="/docs/mcp-plugin"
              target="_blank"
              rel="noreferrer"
              className="w-fit rounded-md text-sm text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              MCP plugin setup
            </a>
          </nav>
        </div>
      </div>
      <div className="border-t">
        <p className="mx-auto max-w-7xl px-4 py-4 text-xs text-muted-foreground sm:px-6">
          © {year} Project S. Bench sales and technical recruiting desks, one workspace.
        </p>
      </div>
    </footer>
  )
}
