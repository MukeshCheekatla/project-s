import { Link, createFileRoute } from "@tanstack/react-router"

import { Button } from "@/components/wrappers/button"
import { PUBLIC_LIST_SEARCH } from "@/features/public-requirements"

export const Route = createFileRoute("/_public/how-to")({
  component: HowToPage,
})

const PRODUCT_LINE =
  "Project S controls nothing about RTR/submissions/placements; it's one shared C2C workspace: bench side drops spreadsheets/Drive, TR side posts/uploads/searches/connects here."

type Step = { title: string; description: string }

const BENCH_STEPS: Array<Step> = [
  {
    title: "Sign up as bench sales",
    description:
      "Create your company workspace with a company email, then complete your company profile. Your workspace is where your bench lives.",
  },
  {
    title: "Add consultants to your bench",
    description:
      "Add consultant records with résumé details, skills, work authorization, rate and availability, instead of keeping separate spreadsheets and Drive folders.",
  },
  {
    title: "Upload your hotlist",
    description:
      "Upload a hotlist workbook to bring consultants into your bench in bulk, preview the sheets, and confirm the import. Keep availability current so the hotlist reflects who can actually start.",
  },
  {
    title: "Search jobs",
    description:
      "Browse open jobs and search by keyword, skills, contract, work mode, location and rate to find matches for your bench.",
  },
  {
    title: "Record submissions you emailed",
    description:
      "After you email a submission, record it on the workspace record — client, rate and date. Sending stays in your email, exactly as today; Project S does not send it.",
  },
]

const RECRUITER_STEPS: Array<Step> = [
  {
    title: "Sign up as a recruiter",
    description:
      "Create your company workspace with a company email, then complete your company profile.",
  },
  {
    title: "Post a requirement",
    description:
      "Add the requirement with structured fields — title, skills, contract, work mode, location and rate — so bench teams can find and match to it.",
  },
  {
    title: "Search candidates",
    description:
      "Search and filter the bench by skills, location, work mode, authorization and availability to build a shortlist.",
  },
  {
    title: "Review and shortlist",
    description:
      "Review matched candidates with the reasons shown, then take the shortlist into your own interview and submission process by email, as today.",
  },
]

function Steps({ steps }: { steps: Array<Step> }) {
  return (
    <ol className="flex flex-col gap-4">
      {steps.map((step, index) => (
        <li key={step.title} className="flex gap-3">
          <span
            aria-hidden="true"
            className="flex size-7 shrink-0 items-center justify-center rounded-full bg-primary text-sm font-semibold text-primary-foreground"
          >
            {index + 1}
          </span>
          <div className="flex min-w-0 flex-col gap-1">
            <h3 className="text-base font-semibold tracking-tight">{step.title}</h3>
            <p className="text-sm text-pretty text-muted-foreground sm:text-base">
              {step.description}
            </p>
          </div>
        </li>
      ))}
    </ol>
  )
}

function HowToPage() {
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-10 px-4 py-12 sm:px-6">
      <div className="flex flex-col gap-2">
        <h1 className="text-3xl font-semibold tracking-tight text-balance sm:text-4xl">
          How to use Project S
        </h1>
        <p className="text-sm text-pretty text-muted-foreground sm:text-base">
          {PRODUCT_LINE} Firms still do RTR, submissions and placements by
          email, as today. Project S is the shared workspace where the work
          is recorded and found.
        </p>
      </div>

      <section className="flex flex-col gap-4" aria-labelledby="bench-heading">
        <h2 id="bench-heading" className="text-xl font-semibold tracking-tight">
          Upload and work your hotlist
        </h2>
        <Steps steps={BENCH_STEPS} />
        <div className="flex flex-wrap gap-2">
          <Button asChild>
            <Link to="/employer/signup">Create your Employer account</Link>
          </Button>
          <Button asChild variant="outline">
            <Link to="/jobs" search={PUBLIC_LIST_SEARCH}>
              Browse C2C jobs
            </Link>
          </Button>
        </div>
      </section>

      <section className="flex flex-col gap-4" aria-labelledby="recruiter-heading">
        <h2 id="recruiter-heading" className="text-xl font-semibold tracking-tight">
          Post and fill jobs
        </h2>
        <Steps steps={RECRUITER_STEPS} />
        <div className="flex flex-wrap gap-2">
          <Button asChild>
            <Link to="/employer/signup">Create your Employer account</Link>
          </Button>
          <Button asChild variant="outline">
            <Link to="/jobs" search={PUBLIC_LIST_SEARCH}>
              See open jobs
            </Link>
          </Button>
        </div>
      </section>

      <section className="flex flex-col gap-2" aria-label="Already have a workspace">
        <h2 className="text-lg font-semibold tracking-tight">
          Already have a workspace?
        </h2>
        <p className="text-sm text-pretty text-muted-foreground sm:text-base">
          Sign in to your Employer workspace to continue where you left off.
        </p>
        <div className="flex flex-wrap gap-2">
          <Button asChild variant="outline">
            <Link to="/employer/login">Sign in</Link>
          </Button>
        </div>
      </section>
    </div>
  )
}
