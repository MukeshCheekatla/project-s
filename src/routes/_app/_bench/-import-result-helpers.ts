/**
 * Turn import server results into the summary the hotlist dialog shows:
 * how many rows landed, how many failed, and the per-row/per-tab reasons.
 * Pure formatting only — import semantics and counting stay in the server
 * functions; these helpers never re-decide what counts as imported.
 */

export type ImportFailureDetail = { label: string; message: string }

export type ImportResultSummary = {
  imported: number
  failed: number
  /** Rows to list: every failure, plus informational tab notes. Capped. */
  details: ImportFailureDetail[]
  /** True when nothing at all was imported and something went wrong. */
  allFailed: boolean
}

/** One report row from importMigrationPlanFn, structurally. */
export type MigrationReportRow = {
  name: string
  destination: string
  imported: number
  message: string | null
}

const MAX_DETAILS = 50
const DUPLICATES_NOTE = /already imported, skipped/

function cap(details: readonly ImportFailureDetail[]): ImportFailureDetail[] {
  return details
    .map((d) => ({ label: d.label.trim(), message: d.message.trim() }))
    .filter((d) => d.label && d.message)
    .slice(0, MAX_DETAILS)
}

/** Pasted-text hotlist result: counts and per-block failures from the server. */
export function summarizePastedImport(result: {
  imported: number
  failed: number
  failures?: readonly ImportFailureDetail[]
}): ImportResultSummary {
  const details = cap(result.failures ?? [])
  return {
    imported: result.imported,
    failed: result.failed,
    details,
    allFailed: result.imported === 0 && result.failed > 0,
  }
}

/**
 * Workbook migration result: the server already reports per tab. A tab is a
 * failure when it carries a message, was not skipped by the user, and is not
 * the informational "already imported, skipped" dedup note (that note is
 * still listed). When nothing imported and no tab failed (e.g. every tab
 * set to Skip), the run-level message becomes the single listed failure.
 */
export function summarizeMigrationReport(
  report: readonly MigrationReportRow[],
  imported: number,
  message?: string | null,
): ImportResultSummary {
  const noted = report.filter((row) => row.message && row.destination !== "skip")
  const failures = noted.filter((row) => !DUPLICATES_NOTE.test(row.message ?? ""))
  const details = cap(
    noted.map((row) => ({ label: row.name + " · " + row.destination, message: row.message ?? "" })),
  )
  if (imported === 0 && failures.length === 0 && message?.trim()) {
    return {
      imported,
      failed: 1,
      details: cap([{ label: "Workbook", message }]),
      allFailed: true,
    }
  }
  return {
    imported,
    failed: failures.length,
    details,
    allFailed: imported === 0 && failures.length > 0,
  }
}
