import { createHash } from 'node:crypto'

import { normalizeTokens } from '../discovery'

/** Canonical JSON: object keys sorted recursively so hashes are stable. */
export function canonicalize(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value ?? null)
  if (Array.isArray(value)) return '[' + value.map(canonicalize).join(',') + ']'
  const record = value as Record<string, unknown>
  return '{' + Object.keys(record).sort().map((key) => JSON.stringify(key) + ':' + canonicalize(record[key])).join(',') + '}'
}

/** The exact hash bound to an approval. Any changed field invalidates it. */
export function payloadHash(payload: unknown): string {
  return createHash('sha256').update(canonicalize(payload)).digest('hex')
}

export type MarketableInput = {
  supplyAuthorization: { status: string; validFrom: Date | null; validUntil: Date | null } | null
  now?: Date
}

/**
 * A partner consultant is marketable only with an active, in-window supply
 * authorization. A consultant with no authorization row is treated as own bench.
 * Never infer authorization from simply having a profile.
 */
export function isMarketable(input: MarketableInput): { marketable: boolean; reason: string } {
  const auth = input.supplyAuthorization
  if (!auth) return { marketable: true, reason: 'own_bench' }
  if (auth.status !== 'authorized') return { marketable: false, reason: 'authorization_not_active' }
  const now = input.now ?? new Date()
  if (auth.validFrom && auth.validFrom > now) return { marketable: false, reason: 'authorization_not_started' }
  if (auth.validUntil && auth.validUntil < now) return { marketable: false, reason: 'authorization_expired' }
  return { marketable: true, reason: 'partner_authorized' }
}

export type OpportunityInput = {
  consultant: { skills: string[]; location: string | null; rateUsd: number | null; workAuthorization: string | null }
  requirement: {
    title: string
    skills: string[]
    location: string | null
    rateUsd: number | null
    workAuthorization: string | null
  }
}

/** Explainable, deterministic bench-sales ranking. No AI and no network. */
export function scoreOpportunity(input: OpportunityInput): {
  score: number
  matchedSkills: string[]
  reasons: string[]
  rateCompatible: boolean
} {
  const required = input.requirement.skills.map((skill) => skill.trim().toLowerCase()).filter(Boolean)
  const held = new Set(input.consultant.skills.map((skill) => skill.trim().toLowerCase()))
  const matchedSkills = required.filter((skill) => held.has(skill))
  const reasons: string[] = []

  let score = 0
  const coverage = required.length ? matchedSkills.length / required.length : 0
  score += Math.round(coverage * 55)
  if (matchedSkills.length) reasons.push(`skills: ${matchedSkills.join(', ')}`)

  const reqLocation = normalizeTokens(input.requirement.location)
  const ownLocation = normalizeTokens(input.consultant.location)
  const locationMatch = reqLocation.some((token) => ownLocation.includes(token))
  if (locationMatch) {
    score += 15
    reasons.push('location match')
  }

  const rateCompatible =
    input.requirement.rateUsd == null ||
    input.consultant.rateUsd == null ||
    input.consultant.rateUsd <= input.requirement.rateUsd
  if (rateCompatible) {
    score += 20
    reasons.push('rate compatible')
  } else reasons.push('rate above the job')

  const requiredVisa = normalizeTokens(input.requirement.workAuthorization)
  const heldVisa = normalizeTokens(input.consultant.workAuthorization)
  if (requiredVisa.length && requiredVisa.every((token) => heldVisa.includes(token))) {
    score += 10
    reasons.push('work authorization matches')
  }

  return { score: Math.min(100, score), matchedSkills, reasons, rateCompatible }
}

export type MarketingDraftInput = {
  contactFirstName: string
  consultantName: string
  consultantTitle: string
  skills: string[]
  location: string | null
  rateUsd: number | null
  requirementTitle: string
  requirementLocation: string | null
}

/** Plain, honest template. It never claims authorization or a verified status. */
export function buildMarketingMessage(input: MarketingDraftInput): { subject: string; body: string } {
  const skills = input.skills.slice(0, 6).join(', ') || input.consultantTitle
  const location = input.location ?? input.requirementLocation ?? 'location on request'
  const rate = input.rateUsd == null ? 'rate on request' : `$${input.rateUsd}/hr`
  return {
    subject: `${input.consultantTitle} available for ${input.requirementTitle}`,
    body: [
      `Hi ${input.contactFirstName},`,
      '',
      `${input.consultantName} is available for ${input.requirementTitle} work.`,
      `Skills: ${skills}. Location: ${location}. Expected rate: ${rate}.`,
      '',
      'Please let me know if this profile is relevant and I will share the details.',
    ].join('\n'),
  }
}
export type HotlistConsultant = {
  fullName: string
  title: string
  skills: string[]
  location: string | null
  rateUsd: number | null
}

/**
 * The daily hotlist email: ONE message listing every available consultant.
 * This is the shape every bench-sales product uses (Ceipal hotlist broadcast,
 * Bullhorn reverse marketing) — not consultant x contact campaigns.
 * Only recorded facts; never claims authorization or verification.
 */
export function buildHotlistEmail(input: { consultants: HotlistConsultant[] }): { subject: string; body: string } {
  const lines = input.consultants.map((consultant) => {
    const skills = consultant.skills.slice(0, 8).join(', ') || consultant.title
    const location = consultant.location ?? 'location on request'
    const rate = consultant.rateUsd == null ? 'rate on request' : `$${consultant.rateUsd}/hr`
    return `- ${consultant.fullName} — ${consultant.title} | ${skills} | ${location} | ${rate}`
  })
  return {
    subject: `Hotlist — ${input.consultants.length} consultant${input.consultants.length === 1 ? '' : 's'} available`,
    body: [
      'Available consultants (hotlist):',
      '',
      ...lines,
      '',
      'Reply if any profile fits your job and I will share the full resume.',
    ].join('\n'),
  }
}
