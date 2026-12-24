const MONTHS: Record<string, number> = {
  jan: 0,
  feb: 1,
  mar: 2,
  apr: 3,
  may: 4,
  jun: 5,
  jul: 6,
  aug: 7,
  sep: 8,
  sept: 8,
  oct: 9,
  nov: 10,
  dec: 11,
}

/** "Nov Submissions-2026" and "NOV Interviews- 2026" both carry their month in the name. */
export function monthFromSheetName(name: string): Date | null {
  const match = name.match(/([a-z]{3,4})[a-z\s-]*?(\d{4})/i)
  if (!match) return null
  const month = MONTHS[match[1]!.toLowerCase()]
  if (month === undefined) return null
  return new Date(Date.UTC(Number(match[2]), month, 1))
}

export function isSubmissionSheetName(name: string): boolean {
  return /submission|out\s*-?\s*side/i.test(name) && !/pivot/i.test(name)
}

export function parseDateCell(value: string, fallback: Date): Date {
  const text = value.trim()
  if (!text) return fallback

  const iso = text.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/)
  if (iso) {
    return new Date(Date.UTC(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3]), 12))
  }

  // The recruiting tab writes 07-17-2026; a first number above 12 means day-first.
  const dashed = text.match(/^(\d{1,2})-(\d{1,2})-(\d{4})$/)
  if (dashed) {
    const first = Number(dashed[1])
    const second = Number(dashed[2])
    const month = first > 12 ? second : first
    const day = first > 12 ? first : second
    return new Date(Date.UTC(Number(dashed[3]), month - 1, day, 12))
  }

  const slash = text.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/)
  if (slash) {
    const year = Number(slash[3]) < 100 ? 2000 + Number(slash[3]) : Number(slash[3])
    return new Date(Date.UTC(year, Number(slash[1]) - 1, Number(slash[2]), 12))
  }

  // An unformatted Excel date cell is the number of days since 1899-12-30.
  if (/^\d{5}$/.test(text)) {
    const serial = Number(text)
    return new Date(Date.UTC(1899, 11, 30) + serial * 86_400_000)
  }

  const parsed = new Date(text)
  return Number.isNaN(parsed.getTime()) ? fallback : parsed
}

/** Midday UTC keeps a date-only value stable across time zones (same convention as imports). */
export function defaultSubmissionDate(now: Date = new Date()): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 12))
}

/** The value used to prefill a native date input for "today". */
export function todayInputDate(now: Date = new Date()): string {
  return defaultSubmissionDate(now).toISOString().slice(0, 10)
}

/** Convert a picked YYYY-MM-DD value; an empty/invalid value falls back (never an Invalid Date). */
export function dateInputToSubmissionDate(value: string, fallback: Date = defaultSubmissionDate()): Date {
  const text = value.trim()
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return fallback
  const parsed = parseDateCell(text, fallback)
  return Number.isNaN(parsed.getTime()) ? fallback : parsed
}
