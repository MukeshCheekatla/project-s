/**
 * Rows <-> payload mapping for the Bench fields editor. The server owns the
 * field contract (bench/functions saveBenchFields: 1-60 fields, label
 * 1-60 chars, dropdown options required); this only translates between the
 * editable rows (options as one comma-separated string) and that payload,
 * and pre-checks the same bounds so the dialog can show the error inline
 * before a round trip. Keys are identity: existing keys are kept verbatim,
 * new rows get a slug derived from their label, made unique in the payload.
 */

export type BenchFieldType = "text" | "number" | "dropdown"

/** Structural subset of a saved bench field (bench BenchField). */
export type BenchFieldLike = {
  key: string
  label: string
  type: BenchFieldType
  options: readonly string[]
  hidden: boolean
}

export type BenchFieldRow = {
  key: string
  label: string
  type: BenchFieldType
  optionsCsv: string
  hidden: boolean
}

export type BenchFieldPayload = {
  key: string
  label: string
  type: BenchFieldType
  options: string[]
  hidden: boolean
}

export type BenchFieldsPayloadResult =
  | { fields: BenchFieldPayload[]; error: null }
  | { fields: []; error: string }

export function blankBenchFieldRow(): BenchFieldRow {
  return { key: "", label: "", type: "text", optionsCsv: "", hidden: false }
}

/** Saved fields -> editable rows. A bench with no fields still gets one row to type into. */
export function benchFieldRowsFromFields(fields: readonly BenchFieldLike[]): BenchFieldRow[] {
  if (fields.length === 0) return [blankBenchFieldRow()]
  return fields.map((field) => ({
    key: field.key,
    label: field.label,
    type: field.type,
    optionsCsv: field.options.join(", "),
    hidden: field.hidden,
  }))
}

function slugify(label: string): string {
  const slug = label
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
  return slug || "field"
}

function uniqueKey(base: string, used: ReadonlySet<string>): string {
  if (!used.has(base)) return base
  for (let n = 2; ; n += 1) {
    const candidate = base + "-" + n
    if (!used.has(candidate)) return candidate
  }
}

/**
 * Editable rows -> save payload, or the first validation error to show
 * inline. Mirrors the server bounds (min 1 / max 60 fields, label 1-60,
 * dropdown needs at least one option) so failures read the same either way.
 */
export function benchFieldsPayloadFromRows(rows: readonly BenchFieldRow[]): BenchFieldsPayloadResult {
  if (rows.length === 0) return { fields: [], error: "Add at least one field." }
  if (rows.length > 60) return { fields: [], error: "A bench can have at most 60 fields." }

  const used = new Set<string>()
  const fields: BenchFieldPayload[] = []
  for (const [index, row] of rows.entries()) {
    const label = row.label.trim()
    if (!label) return { fields: [], error: "Field " + (index + 1) + " needs a label." }
    if (label.length > 60) {
      return { fields: [], error: "Field \"" + label.slice(0, 30) + "\" is too long (60 characters max)." }
    }
    const options =
      row.type === "dropdown"
        ? row.optionsCsv.split(",").map((o) => o.trim()).filter(Boolean)
        : []
    if (row.type === "dropdown" && options.length === 0) {
      return { fields: [], error: "Dropdown field \"" + label + "\" needs at least one option." }
    }
    const kept = row.key.trim()
    const key = uniqueKey(kept || slugify(label), used)
    used.add(key)
    fields.push({ key, label, type: row.type, options, hidden: row.hidden })
  }
  return { fields, error: null }
}
