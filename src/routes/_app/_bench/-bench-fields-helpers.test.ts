import { describe, expect, it } from "vitest"

import {
  benchFieldRowsFromFields,
  benchFieldsPayloadFromRows,
  blankBenchFieldRow,
  type BenchFieldRow,
} from "./-bench-fields-helpers"

function row(partial: Partial<BenchFieldRow> = {}): BenchFieldRow {
  return { key: "", label: "", type: "text", optionsCsv: "", hidden: false, ...partial }
}

describe("benchFieldRowsFromFields", () => {
  it("turns saved fields into rows with options joined as comma-separated text", () => {
    expect(
      benchFieldRowsFromFields([
        { key: "visa", label: "Visa", type: "dropdown", options: ["H1B", "GC"], hidden: true },
        { key: "rateUsd", label: "Rate", type: "number", options: [], hidden: false },
      ]),
    ).toEqual([
      { key: "visa", label: "Visa", type: "dropdown", optionsCsv: "H1B, GC", hidden: true },
      { key: "rateUsd", label: "Rate", type: "number", optionsCsv: "", hidden: false },
    ])
  })

  it("gives a fieldless bench one blank row to type into", () => {
    expect(benchFieldRowsFromFields([])).toEqual([blankBenchFieldRow()])
  })
})

describe("benchFieldsPayloadFromRows", () => {
  it("keeps existing keys, splits dropdown options, and clears options for other types", () => {
    const result = benchFieldsPayloadFromRows([
      row({ key: "visa", label: " Visa ", type: "dropdown", optionsCsv: "H1B, GC,, USC ", hidden: true }),
      row({ key: "rateUsd", label: "Rate", type: "number", optionsCsv: "ignored, anyway" }),
    ])
    expect(result).toEqual({
      error: null,
      fields: [
        { key: "visa", label: "Visa", type: "dropdown", options: ["H1B", "GC", "USC"], hidden: true },
        { key: "rateUsd", label: "Rate", type: "number", options: [], hidden: false },
      ],
    })
  })

  it("derives a slug key from the label for new rows and keeps keys unique", () => {
    const result = benchFieldsPayloadFromRows([
      row({ label: "Clearance Level!" }),
      row({ label: "Clearance Level" }),
      row({ label: "!!!" }),
    ])
    expect(result.error).toBeNull()
    if (result.error === null) {
      expect(result.fields.map((f) => f.key)).toEqual(["clearance-level", "clearance-level-2", "field"])
    }
  })

  it("rejects zero rows (server minimum is one field)", () => {
    expect(benchFieldsPayloadFromRows([])).toEqual({ fields: [], error: "Add at least one field." })
  })

  it("rejects a blank label and names its row", () => {
    expect(benchFieldsPayloadFromRows([row({ label: "Ok" }), row({ label: "  " })]).error).toBe(
      "Field 2 needs a label.",
    )
  })

  it("rejects a dropdown with no options", () => {
    expect(
      benchFieldsPayloadFromRows([row({ label: "Visa", type: "dropdown", optionsCsv: " , ," })]).error,
    ).toBe('Dropdown field "Visa" needs at least one option.')
  })

  it("rejects more than 60 rows", () => {
    const rows = Array.from({ length: 61 }, (_, i) => row({ label: "F" + (i + 1) }))
    expect(benchFieldsPayloadFromRows(rows).error).toBe("A bench can have at most 60 fields.")
  })
})
