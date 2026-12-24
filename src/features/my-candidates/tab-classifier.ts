/**
 * Workbook tab classification for sheet migration (docs/research/sheet-migration-design.md).
 * Header fingerprint beats tab name; ambiguity defaults to Skip, never to
 * Consultants. Pure functions over parsed headers — no I/O.
 */

export type TabDestination = "bench" | "submissions" | "interviews" | "skip"
export type TabConfidence = "high" | "medium" | "low"

export type PlannedTab = {
  name: string
  rowCount: number
  destination: TabDestination
  confidence: TabConfidence
  reason: string
}

function norm(header: string): string {
  return header.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim()
}

function has(headers: string[], ...needles: string[]): boolean {
  return headers.some((h) => needles.some((n) => norm(h).includes(n)))
}

function nameHints(name: string): { bench: boolean; submissions: boolean; interviews: boolean; junk: boolean } {
  const n = name.toLowerCase()
  return {
    bench: /bench|hotlist|consultant|resource|active/i.test(n),
    submissions: /submission|out\s*-?\s*side/i.test(n),
    interviews: /interview/i.test(n),
    junk: /pivot|sheet\d*|report/i.test(n),
  }
}

/**
 * Classify one parsed tab. Slice 1 destinations: bench / submissions / skip
 * (interviews tabs are detected and labelled, but locked to Skip until the
 * interviews import is wired into this flow).
 */
export function classifyTab(input: { name: string; headers: string[]; rowCount: number }): PlannedTab {
  const { name, headers, rowCount } = input
  const hints = nameHints(name)

  if (rowCount === 0 || headers.length === 0) {
    return { name, rowCount, destination: "skip", confidence: "high", reason: "Empty tab" }
  }
  if (/pivot/i.test(name)) {
    return { name, rowCount, destination: "skip", confidence: "high", reason: "Pivot/report tab — not source data" }
  }

  const interviewHeader =
    has(headers, "date of interview", "interview date") &&
    has(headers, "technical screening", "screening")
  const submissionHeader =
    has(headers, "chain") &&
    has(headers, "candidate", "consultant") &&
    (has(headers, "vendor") || has(headers, "client"))
  const benchHeader =
    has(headers, "full name", "candidate name", "consultant name", "name") &&
    has(headers, "skill", "technology", "rate", "visa", "authorization", "experience")

  if (interviewHeader) {
    return {
      name, rowCount, destination: "interviews", confidence: "high",
      reason: "Interview columns detected (Date of Interview + Technical Screening)",
    }
  }
  if (submissionHeader && benchHeader && !hints.submissions) {
    return {
      name, rowCount, destination: "skip", confidence: "low",
      reason: "Columns match both submissions and bench — pick a destination yourself",
    }
  }
  if (submissionHeader) {
    return {
      name, rowCount,
      destination: hints.submissions ? "submissions" : "submissions",
      confidence: hints.submissions ? "high" : "medium",
      reason: hints.submissions
        ? "Submission columns + submission tab name"
        : "Submission columns (Chain, candidate, vendor/client)",
    }
  }
  if (benchHeader && !hints.submissions && !hints.interviews) {
    return {
      name, rowCount, destination: "bench",
      confidence: hints.bench ? "high" : "medium",
      reason: hints.bench ? "Bench columns + bench tab name" : "Bench columns (name + skills/rate/visa)",
    }
  }
  if (hints.interviews) {
    return {
      name, rowCount, destination: "interviews", confidence: "medium",
      reason: "Tab name says interviews — confirm columns before importing",
    }
  }
  if (hints.submissions && !benchHeader) {
    return {
      name, rowCount, destination: "submissions", confidence: "low",
      reason: "Tab name says submissions but columns are unclear — check before importing",
    }
  }
  return {
    name, rowCount, destination: "skip", confidence: "low",
    reason: hints.junk ? "Looks like a scratch/report tab" : "Could not tell what this tab is — skipped by default",
  }
}

export function classifyTabs(sheets: Array<{ name: string; headers: string[]; rowCount: number }>): PlannedTab[] {
  return sheets.map(classifyTab)
}
