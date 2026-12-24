/** Normalize a sheet location cell: collapse comma runs, fix spacing. Values stay verbatim otherwise. */
export function cleanLocation(value: string): string {
  return value
    .replace(/[\u00A0\s]+/g, " ")
    .replace(/\s+,\s*/g, ", ")
    .replace(/,(\s*,)+/g, ", ")
    .replace(/\s*,\s*/g, ", ")
    .trim()
    .replace(/,$/, "")
}
