import { describe, expect, it } from "vitest"

import {
  summarizeMigrationReport,
  summarizePastedImport,
  type MigrationReportRow,
} from "./-import-result-helpers"

describe("summarizePastedImport", () => {
  it("passes counts and per-block failures through", () => {
    const summary = summarizePastedImport({
      imported: 2,
      failed: 1,
      failures: [{ label: "Block 3: Ada Lovelace", message: "Could not find a consultant name; pass fullName explicitly" }],
    })
    expect(summary).toEqual({
      imported: 2,
      failed: 1,
      details: [{ label: "Block 3: Ada Lovelace", message: "Could not find a consultant name; pass fullName explicitly" }],
      allFailed: false,
    })
  })

  it("marks all-failed only when nothing imported and something failed", () => {
    expect(summarizePastedImport({ imported: 0, failed: 2, failures: [] }).allFailed).toBe(true)
    expect(summarizePastedImport({ imported: 0, failed: 0, failures: [] }).allFailed).toBe(false)
    expect(summarizePastedImport({ imported: 1, failed: 3, failures: [] }).allFailed).toBe(false)
  })

  it("tolerates a missing failures list and caps details at 50", () => {
    expect(summarizePastedImport({ imported: 1, failed: 0 }).details).toEqual([])
    const failures = Array.from({ length: 80 }, (_, i) => ({ label: "Block " + (i + 1), message: "bad" }))
    expect(summarizePastedImport({ imported: 0, failed: 80, failures }).details).toHaveLength(50)
  })
})

function row(partial: Partial<MigrationReportRow>): MigrationReportRow {
  return { name: "Sheet1", destination: "bench", imported: 0, message: null, ...partial }
}

describe("summarizeMigrationReport", () => {
  it("lists tab errors as failures with tab and destination", () => {
    const summary = summarizeMigrationReport(
      [
        row({ name: "Bench A", imported: 12 }),
        row({ name: "Bench B", message: "Bench import failed" }),
        row({ name: "Old", destination: "skip", message: "Skipped" }),
      ],
      12,
      null,
    )
    expect(summary.imported).toBe(12)
    expect(summary.failed).toBe(1)
    expect(summary.details).toEqual([{ label: "Bench B · bench", message: "Bench import failed" }])
    expect(summary.allFailed).toBe(false)
  })

  it("lists the already-imported dedup note without counting it as failed", () => {
    const summary = summarizeMigrationReport(
      [
        row({ name: "Subs", destination: "submissions", message: "4 already imported, skipped" }),
        row({ name: "Bench A", imported: 3 }),
      ],
      3,
      null,
    )
    expect(summary.failed).toBe(0)
    expect(summary.details).toEqual([
      { label: "Subs · submissions", message: "4 already imported, skipped" },
    ])
  })

  it("marks all-failed when every tab errored and nothing imported", () => {
    const summary = summarizeMigrationReport(
      [row({ name: "A", message: "Bench import failed" }), row({ name: "B", message: "Bench import failed" })],
      0,
      null,
    )
    expect(summary.allFailed).toBe(true)
    expect(summary.failed).toBe(2)
  })

  it("surfaces the run-level message when all tabs were skipped", () => {
    const summary = summarizeMigrationReport(
      [row({ name: "A", destination: "skip", message: "Skipped" })],
      0,
      "All tabs were set to Skip — nothing to import",
    )
    expect(summary).toEqual({
      imported: 0,
      failed: 1,
      details: [{ label: "Workbook", message: "All tabs were set to Skip — nothing to import" }],
      allFailed: true,
    })
  })
})
