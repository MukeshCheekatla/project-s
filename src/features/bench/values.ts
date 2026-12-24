/**
 * Pure parsers for consultant field values as typed or imported. Bench owns the
 * consultant profile shape, so the parsers for its fields live here; importers
 * and sheet editors share one implementation.
 */

export function parseRate(value: string): number | null {
  const match = value.replace(/,/g, '').match(/\d+(?:\.\d+)?/)
  if (!match) return null
  const parsed = Math.round(Number(match[0]))
  return Number.isFinite(parsed) ? parsed : null
}

export function parseYears(value: string): number | null {
  const match = value.match(/\d+/)
  if (!match) return null
  const parsed = Number(match[0])
  return Number.isFinite(parsed) ? parsed : null
}

/** The bench tab writes Onsite/Remote, Remote, Hybrid, or WFH. */
export function parseWorkMode(value: string): 'onsite' | 'remote' | 'hybrid' | null {
  const text = value.trim().toLowerCase()
  if (!text) return null
  if (/hybrid/.test(text)) return 'hybrid'
  if (/remote|wfh|work from home/.test(text)) return 'remote'
  if (/onsite|on-site|on site|in office/.test(text)) return 'onsite'
  return null
}
