import { Link, createFileRoute } from "@tanstack/react-router"

import { Button } from "@/components/wrappers/button"

export const Route = createFileRoute("/_public/docs")({
  head: () => ({
    meta: [
      { title: "Docs | Project S" },
      {
        name: "description",
        content: "How to use Project S: jobs, consultants, the workspace, and the MCP plugin setup.",
      },
    ],
  }),
  component: DocsPage,
})

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      <h2 className="text-lg font-semibold tracking-tight">{title}</h2>
      {children}
    </section>
  )
}

function DocsPage() {
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-8 px-4 py-12 sm:px-6">
      <div className="flex flex-col gap-2">
        <h1 className="text-3xl font-semibold tracking-tight text-balance sm:text-4xl">Docs</h1>
        <p className="text-sm text-pretty text-muted-foreground sm:text-base">
          Project S is one shared C2C workspace for bench sales and technical recruiting.
          Use the public pages to browse, and sign in to work with your team.
        </p>
      </div>

      <Section title="Browse jobs">
        <p className="text-sm text-pretty text-muted-foreground sm:text-base">
          Open jobs from participating teams are public. Search by job title, skill or company,
          then narrow by job type, work type, posted date, state and city. Open a job to see
          the full description and rate.
        </p>
        <div>
          <Button asChild variant="outline" size="sm">
            <Link to="/jobs" search={{}}>Browse jobs</Link>
          </Button>
        </div>
      </Section>

      <Section title="Find consultants">
        <p className="text-sm text-pretty text-muted-foreground sm:text-base">
          The consultant directory lists available bench consultants across teams. Search by
          name, skill, title or location, and filter by work type, visa, state, city and minimum rate.
        </p>
        <div>
          <Button asChild variant="outline" size="sm">
            <Link to="/all-candidates" search={{}}>Browse consultants</Link>
          </Button>
        </div>
      </Section>

      <Section title="Workspace">
        <p className="text-sm text-pretty text-muted-foreground sm:text-base">
          One Employer account covers both desks. Post jobs, upload your bench, search talent,
          and record submissions and interviews in one place. Project S records the work; it never
          sends submissions for you. RTR, submissions and placements stay by email.
        </p>
        <div className="flex flex-wrap gap-2">
          <Button asChild variant="outline" size="sm">
            <Link to="/employer/signup">Create employer account</Link>
          </Button>
          <Button asChild variant="outline" size="sm">
            <Link to="/pricing">See pricing</Link>
          </Button>
        </div>
      </Section>

      <Section title="MCP plugin">
        <p className="text-sm text-pretty text-muted-foreground sm:text-base">
          Connect an AI agent to your workspace with the MCP plugin. The agent searches jobs and
          consultants, scores matches and records workspace notes through the same records you use.
        </p>
        <p className="text-sm text-pretty text-muted-foreground sm:text-base">
          The setup guide is plain text at{" "}
          <a
            href="/docs/mcp-plugin"
            target="_blank"
            rel="noreferrer"
            className="font-medium text-foreground hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            /docs/mcp-plugin
          </a>
          . It lists the endpoint, token, and client configuration steps.
        </p>
      </Section>

      <Section title="Questions">
        <p className="text-sm text-pretty text-muted-foreground sm:text-base">
          Need help?{" "}
          <Link
            to="/contact"
            className="font-medium text-foreground hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            Contact us
          </Link>
          .
        </p>
      </Section>
    </div>
  )
}
