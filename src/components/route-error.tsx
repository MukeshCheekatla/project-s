"use client"

import { Link } from "@tanstack/react-router"
import {
  CloudOff,
  Coffee,
  Ghost,
  KeyRound,
  RotateCcw,
  SearchX,
  ServerCrash,
  ShieldX,
  TriangleAlert,
  Turtle,
  type LucideIcon,
} from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/wrappers/button"
import { EmptyMedia } from "@/components/ui/empty"

export type ErrorCode = 400 | 401 | 403 | 404 | 418 | 429 | 500 | 503

export const ERROR_CODES: ErrorCode[] = [400, 401, 403, 404, 418, 429, 500, 503]

type ErrorEntry = {
  code: ErrorCode
  icon: LucideIcon
  mood: string
  title: string
  description: string
  ticketHeading: string
  ticketLines: string[]
  tips: string[]
  primary: { label: string; to: "/" | "/employer/login" }
}

const ERROR_PAGES: Record<ErrorCode, ErrorEntry> = {
  400: {
    code: 400,
    icon: TriangleAlert,
    mood: "Your request arrived dressed wrong",
    title: "400 — Bad Request",
    description:
      "The server read your request and declined.",
    ticketHeading: "The receipt",
    ticketLines: [
      "Received: something.",
      "Understood: significantly less.",
      "Verdict: no.",
    ],
    tips: [
      "Check for a stray character you pasted with great confidence.",
      "One of us typo'd. Statistically, it was you.",
      "Try again with slightly less... flair.",
    ],
    primary: { label: "Back to something real", to: "/" },
  },
  401: {
    code: 401,
    icon: KeyRound,
    mood: "The guest list has spoken",
    title: "401 — Unauthorized",
    description:
      "This page has a guest list. You're not on it.",
    ticketHeading: "Guest list status",
    ticketLines: [
      "Name on list: no.",
      "Sunglasses-and-fake-moustache disguise: detected.",
      "Suggested fix: the login page, two doors down.",
    ],
    tips: [
      "Log in — your workspace missed you.",
      "New here? Sign up takes less time than this roast.",
      "Borrowing a colleague's session is not a strategy.",
    ],
    primary: { label: "Log in properly", to: "/employer/login" },
  },
  403: {
    code: 403,
    icon: ShieldX,
    mood: "Bounced at the velvet rope",
    title: "403 — Forbidden",
    description:
      "Logged in, recognized, still not invited.",
    ticketHeading: "Rope report",
    ticketLines: [
      "Identity: confirmed.",
      "Permission: absolutely not.",
      "Bouncer's comment: \"He seems nice, but no.\"",
    ],
    tips: [
      "Head back to your own workspace — it has your name on it.",
      "Need access? Ask an admin, not the URL bar.",
      "Retyping the address in bold will not help.",
    ],
    primary: { label: "Go to home", to: "/" },
  },
  404: {
    code: 404,
    icon: SearchX,
    mood: "This page has left the bench",
    title: "404 — Not Found",
    description:
      "We searched everywhere. It's not here. It was never here.",
    ticketHeading: "Missing poster",
    ticketLines: [
      "WANTED: one (1) page, dead or alive. Preferably alive.",
      "Last seen: never, as far as anyone can tell.",
      "Reward: our eternal gratitude and this page.",
    ],
    tips: [
      "Check the link for a trailing typo — they breed in the wild.",
      "The home page knows where everything actually lives.",
      "If someone sent you this link, send them this page back.",
    ],
    primary: { label: "Back to home", to: "/" },
  },
  418: {
    code: 418,
    icon: Coffee,
    mood: "Certified since 1998",
    title: "418 — I'm a Teapot",
    description:
      "A real HTTP code from 1998. Nobody knows why.",
    ticketHeading: "Brew notes",
    ticketLines: [
      "Contents: technically tea.",
      "Function: none whatsoever.",
      "Morale impact: surprisingly high.",
    ],
    tips: [
      "Accept the cuppa. You've earned it by reading this far.",
      "This code can never be a real error here — you're safe.",
      "Tell your friends. Watch their faces.",
    ],
    primary: { label: "I'll have the tea, thanks", to: "/" },
  },
  429: {
    code: 429,
    icon: Turtle,
    mood: "Easy, turbo",
    title: "429 — Too Many Requests",
    description:
      "You've asked enough. The server needs a breather.",
    ticketHeading: "Cooldown ticket",
    ticketLines: [
      "Requests sent: all of them.",
      "Requests processed: a respectable subset.",
      "Estimated recovery: one deep breath.",
    ],
    tips: [
      "Wait a moment, then try again at human speed.",
      "Refreshing five times is not five separate strategies.",
      "Pretend you're calm. The server can tell.",
    ],
    primary: { label: "Home, slowly", to: "/" },
  },
  500: {
    code: 500,
    icon: ServerCrash,
    mood: "Our server is having a moment",
    title: "500 — Internal Server Error",
    description:
      "Something broke on our side. We're staring at logs.",
    ticketHeading: "What you can do",
    ticketLines: [
      "Wait a moment, then try again.",
      "Your saved work is safe.",
      "Still failing? Reload the page.",
    ],
    tips: [
      "Hit “Try again” — hope is a valid debugging tool.",
      "If it persists, it's definitely our problem, not yours.",
      "Screenshot this page for the group chat. It slaps.",
    ],
    primary: { label: "Back to home", to: "/" },
  },
  503: {
    code: 503,
    icon: CloudOff,
    mood: "Out getting coffee",
    title: "503 — Service Unavailable",
    description:
      "The server stepped out for coffee. Back soon.",
    ticketHeading: "Out-of-office note",
    ticketLines: [
      "Status: away, but emotionally available later.",
      "Return time: soon-ish. Vague on purpose.",
      "Urgent matters: please hold with both hands.",
    ],
    tips: [
      "Give it a minute — caffeine-based recovery is underway.",
      "Reload once. Reloading ten times changes nothing.",
      "Your data is fine. The server's just being like this today.",
    ],
    primary: { label: "Check back via home", to: "/" },
  },
}

export function parseErrorCode(value: string): ErrorCode | null {
  const parsed = Number.parseInt(value, 10)
  return ERROR_CODES.includes(parsed as ErrorCode) ? (parsed as ErrorCode) : null
}

/** Pull an HTTP-ish status out of whatever a loader/render threw at us. */
export function errorCodeFromError(error: unknown): ErrorCode {
  let status: number | null = null
  if (error !== null && typeof error === "object") {
    const candidate = error as Record<string, unknown>
    for (const key of ["status", "statusCode", "code"]) {
      if (typeof candidate[key] === "number") {
        status = candidate[key] as number
        break
      }
    }
    if (status === null) {
      const message = candidate.message
      if (typeof message === "string") {
        const match = message.match(/\b(400|401|403|404|418|429|500|503)\b/)
        if (match) status = Number.parseInt(match[1]!, 10)
        else if (/not found/i.test(message)) status = 404
      }
    }
  }
  if (status === null) return 500
  if (ERROR_CODES.includes(status as ErrorCode)) return status as ErrorCode
  if (status === 503) return 503
  return status >= 500 ? 500 : status >= 400 ? 400 : 500
}

function MissingPoster() {
  return (
    <Card variant="poster" className="relative w-full max-w-sm -rotate-1 text-center">
      <div aria-hidden="true" className="absolute top-0 left-1/2 h-5 w-24 -translate-x-1/2 -translate-y-3 rotate-3 rounded-sm bg-muted shadow-sm" />
      <CardContent>
      <p className="text-4xl font-bold tracking-widest">WANTED</p>
      <p className="pt-1 text-xs font-semibold tracking-wide text-muted-foreground">
        DEAD OR ALIVE — PREFERABLY ALIVE
      </p>
      <div className="mt-4 grid h-28 place-items-center rounded-sm bg-muted">
        <div className="flex flex-col items-center gap-2">
          <Ghost className="size-12 text-muted-foreground" />
          <p className="text-xs text-pretty text-muted-foreground">(photo of the page — it never existed)</p>
        </div>
      </div>
      <p className="pt-4 text-lg font-bold tracking-wide">ONE (1) PAGE</p>
      <p className="pt-1 text-xs text-muted-foreground">Last seen: never, as far as anyone can tell</p>
      <div className="flex justify-center pt-3">
        <Badge variant="destructive" className="rotate-3">
          Reward: our eternal gratitude + this page
        </Badge>
      </div>
      </CardContent>
    </Card>
  )
}

export function ErrorPage({
  code,
  onRetry,
  detail,
}: {
  code: ErrorCode
  onRetry?: () => void
  detail?: string
}) {
  const entry = ERROR_PAGES[code]
  const Icon = entry.icon
  const isServerError = code === 500 || code === 503

  return (
    <main className="mx-auto flex min-h-svh w-full max-w-5xl flex-col items-start justify-center gap-5 px-4 py-8 sm:px-6">
      <Badge variant="secondary" className="-rotate-2">
        {entry.mood}
      </Badge>

      <div className="grid w-full items-start gap-6 sm:grid-cols-2">
        <div className="flex flex-col items-start gap-3">
          <div className="flex items-center gap-3">
            <EmptyMedia variant="icon">
              <Icon />
            </EmptyMedia>
            <p aria-hidden="true" className="text-7xl font-bold tracking-tight text-primary sm:text-8xl">
              {entry.code}
            </p>
          </div>
          <h1 className="text-2xl font-semibold tracking-tight text-balance">{entry.title}</h1>
          <p className="text-sm leading-relaxed text-pretty text-muted-foreground">
            {entry.description}
          </p>
          {detail && import.meta.env.DEV ? (
            <p className="text-xs break-words text-muted-foreground">
              <span className="font-mono">For the engineers: {detail}</span>
            </p>
          ) : null}
          <div className="flex flex-wrap justify-start gap-2">
            {isServerError ? (
              <Button
                type="button"
                onClick={() => {
                  if (onRetry) onRetry()
                  else if (typeof window !== "undefined") window.location.reload()
                }}
              >
                <RotateCcw data-icon="inline-start" />
                Try again
              </Button>
            ) : null}
            <Button asChild variant={isServerError ? "outline" : "default"}>
              <Link to={entry.primary.to}>{entry.primary.label}</Link>
            </Button>
            <Button asChild variant="outline">
              <Link to="/">Home</Link>
            </Button>
          </div>
        </div>

        <div className="flex flex-col items-start">
          {code === 404 ? (
            <MissingPoster />
          ) : (
            <Card className="w-full max-w-md text-left">
              <CardHeader>
                <CardTitle>{entry.ticketHeading}</CardTitle>
              </CardHeader>
              <CardContent>
                <ul className="flex flex-col gap-1">
                  {entry.ticketLines.map((line) => (
                    <li key={line} className="text-xs text-pretty text-muted-foreground">
                      {line}
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          )}
        </div>
      </div>

    </main>
  )
}

/** Shown when a route loader or render fails. Picks the roast by status. */
export function RouteError({
  error,
  reset,
}: {
  error: unknown
  reset: () => void
}) {
  const code = errorCodeFromError(error)
  const detail = error instanceof Error ? error.message : undefined
  return <ErrorPage code={code} onRetry={reset} detail={detail} />
}

/** Shown for unknown URLs. */
export function RouteNotFound() {
  return <ErrorPage code={404} />
}
