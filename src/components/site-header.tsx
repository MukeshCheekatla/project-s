"use client"

import { Link, useLocation } from "@tanstack/react-router"
import { Search } from "lucide-react"
import { cn } from "@/components/ui/utils"

import { Button } from "@/components/wrappers/button"
import { ThemeToggle } from "@/features/shell"

const skipLinkClass =
  "sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-50 focus:inline-flex focus:items-center focus:rounded-md focus:bg-background focus:px-3 focus:py-2 focus:text-sm focus:font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"

function openPalette() {
  window.dispatchEvent(new CustomEvent("projects:open-palette"))
}

/**
 * Shared public header: one row at every size. Every control is h-9.
 * Nav links show from md up; below md they are reached via the search
 * palette and the footer. No menu widget.
 */
export function SiteHeader({ isAuthed = false }: { isAuthed?: boolean }) {
  const pathname = useLocation({ select: (location) => location.pathname })

  // The public jobs surfaces are the listing and a detail page; the
  // workspace list at /jobs/manage is not where this link goes.
  const isPublicJobs =
    pathname === "/jobs" || pathname.startsWith("/jobs/")
  const isPublicCandidates =
    pathname === "/all-candidates" || pathname.startsWith("/consultants/")

  return (
    <header className="sticky top-0 z-40 border-b bg-background/95 backdrop-blur">
      <a href="#main-content" className={skipLinkClass}>
        Skip to content
      </a>
      <div className="mx-auto flex h-14 max-w-7xl items-center gap-2 px-4 sm:px-6">
        <Link
          to="/"
          className="inline-flex shrink-0 items-center gap-2 rounded-md text-sm font-semibold tracking-tight focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          <span className="grid size-7 place-items-center rounded-lg bg-primary text-xs font-bold text-primary-foreground">
            T
          </span>
          <span className="hidden lg:inline">Project S</span>
        </Link>

        <nav aria-label="Site" className="ml-2 hidden items-center gap-1 md:flex">
          <Link
            to="/jobs"
            search={{}}
            aria-current={isPublicJobs ? "page" : undefined}
            className={cn(
              "inline-flex h-9 items-center rounded-md px-2.5 text-sm whitespace-nowrap text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring lg:px-3",
              isPublicJobs && "bg-accent font-medium text-foreground",
            )}
          >
            Jobs
          </Link>
          <Link
            to="/all-candidates"
            search={{ q: "", skills: "", mode: "all", visa: "", state: "", city: "", minRate: "", page: 1, pageSize: 20 }}
            aria-current={isPublicCandidates ? "page" : undefined}
            className={cn(
              "inline-flex h-9 items-center rounded-md px-2.5 text-sm whitespace-nowrap text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring lg:px-3",
              isPublicCandidates && "bg-accent font-medium text-foreground",
            )}
          >
            Consultants
          </Link>
          {isAuthed ? (
<Link
            to="/candidates"
            search={{ q: "", posted: "any", state: "", city: "", mode: "any", visa: "", availability: "all", page: 1, pageSize: 20, sort: "updatedAt.desc", scope: "team" }}
            className={cn(
              "inline-flex h-9 items-center rounded-md px-2.5 text-sm whitespace-nowrap text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring lg:px-3",
            )}
          >
            My bench
          </Link>
          ) : null}
        </nav>

        <div className="ml-auto flex shrink-0 items-center gap-2">
          <Button
            type="button"
            variant="outline"
            onClick={openPalette}
            aria-label="Search"
            className="px-2 lg:px-3"
          >
            <Search data-icon="inline-start" />
            <span className="hidden lg:inline">Search</span>
            <kbd className="ml-2 hidden rounded border border-input bg-muted px-1.5 py-0.5 text-xs font-medium lg:inline-flex">
              Ctrl K
            </kbd>
          </Button>
          <ThemeToggle />
          <Link
            to="/employer/login"
            className="inline-flex h-9 items-center rounded-md px-3 text-sm font-medium whitespace-nowrap transition-colors hover:bg-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            Employer login
          </Link>
          <Link
            to="/login"
            className="hidden h-9 items-center rounded-md px-3 text-sm font-medium whitespace-nowrap transition-colors hover:bg-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring sm:inline-flex"
          >
            Consultant login
          </Link>
          <Button asChild className="hidden md:inline-flex">
            <Link to="/employer/signup">Employer sign up</Link>
          </Button>
        </div>
      </div>
    </header>
  )
}
