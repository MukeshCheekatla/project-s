import { Link, createFileRoute } from "@tanstack/react-router"

import { Button } from "@/components/wrappers/button"

// TODO: founder to confirm the public contact email. While empty, this page
// shows no address and directs people to their team/workspace admin instead.
const CONTACT_EMAIL = ""

export const Route = createFileRoute("/_public/contact")({
  component: ContactPage,
})

function ContactPage() {
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-8 px-4 py-12 sm:px-6">
      <div className="flex flex-col gap-2">
        <h1 className="text-3xl font-semibold tracking-tight text-balance sm:text-4xl">
          Contact
        </h1>
        <p className="max-w-2xl text-sm text-pretty text-muted-foreground sm:text-base">
          Questions about your account or workspace? Start with your
          team/workspace admin — they manage members, roles and access for
          your company workspace.
        </p>
      </div>

      {CONTACT_EMAIL ? (
        <section className="flex flex-col gap-2" aria-label="Email us">
          <h2 className="text-lg font-semibold tracking-tight">Email us</h2>
          <p className="text-sm text-pretty text-muted-foreground sm:text-base">
            Write to{" "}
            <a
              href={`mailto:${CONTACT_EMAIL}`}
              className="font-medium text-foreground underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              {CONTACT_EMAIL}
            </a>{" "}
            and include your company name and what you need help with.
          </p>
        </section>
      ) : (
        <section className="flex flex-col gap-2" aria-label="Getting help">
          <h2 className="text-lg font-semibold tracking-tight">Getting help</h2>
          <p className="text-sm text-pretty text-muted-foreground sm:text-base">
            For account help, contact your team/workspace admin. They can
            help with sign-in, team membership and workspace access for your
            company.
          </p>
          <p className="text-sm text-pretty text-muted-foreground sm:text-base">
            For data questions about your workspace records, your admin can
            also point you to the right person in your firm.
          </p>
        </section>
      )}

      <div className="flex flex-wrap gap-2">
        <Button asChild>
          <Link to="/employer/login">Sign in</Link>
        </Button>
        <Button asChild variant="outline">
          <Link to="/employer/signup">Create a workspace</Link>
        </Button>
      </div>
    </div>
  )
}
