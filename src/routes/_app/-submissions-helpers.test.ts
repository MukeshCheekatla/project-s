import { describe, expect, it } from 'vitest'

import {
  SUBMISSION_CHAINS,
  SUBMISSION_STATUSES,
  adjacentMonth,
  buildSubmissionInput,
  monthOptionLabel,
  outsideCandidateHref,
  partialCandidateMatches,
  resolveSubmissionMonth,
  type NewSubmissionValues,
  type SubmissionMonth,
} from './-submissions-helpers'

const base: NewSubmissionValues = {
  candidateId: '',
  outsideName: '',
  recipient: 'Acme Corp',
  submittedAt: '2026-11-29',
  rateUsd: '',
  chain: '',
  technology: '',
  vendorCompany: '',
  implementationPartner: '',
  clientName: '',
  location: '',
  feedback: '',
  recruiterId: '',
  status: '',
}

const fallback = new Date('2026-01-02T12:00:00Z')

describe('buildSubmissionInput', () => {
  it('uses a bench candidate id when selected', () => {
    const result = buildSubmissionInput({ ...base, candidateId: 'cand-1' }, fallback)
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.data.candidateId).toBe('cand-1')
    expect(result.data.candidateName).toBeUndefined()
  })

  it('uses a trimmed outside name when no bench candidate is selected', () => {
    const result = buildSubmissionInput({ ...base, outsideName: '  Jane Doe  ' }, fallback)
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.data.candidateName).toBe('Jane Doe')
    expect(result.data.candidateId).toBeUndefined()
  })

  it('rejects both a bench candidate and an outside name together', () => {
    const result = buildSubmissionInput(
      { ...base, candidateId: 'cand-1', outsideName: 'Jane Doe' },
      fallback,
    )
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.error).toMatch(/not both/i)
  })

  it('rejects when neither a bench candidate nor an outside name is given', () => {
    const result = buildSubmissionInput(base, fallback)
    expect(result.ok).toBe(false)
  })

  it('rejects an outside name shorter than two characters', () => {
    const result = buildSubmissionInput({ ...base, outsideName: 'J' }, fallback)
    expect(result.ok).toBe(false)
  })

  it('requires a recipient of at least two characters', () => {
    expect(buildSubmissionInput({ ...base, candidateId: 'cand-1', recipient: 'A' }, fallback).ok).toBe(false)
    expect(buildSubmissionInput({ ...base, candidateId: 'cand-1', recipient: '  ' }, fallback).ok).toBe(false)
  })

  it('converts the date input to a UTC-noon submission date', () => {
    const result = buildSubmissionInput({ ...base, candidateId: 'cand-1' }, fallback)
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.data.submittedAt?.toISOString()).toBe('2026-11-29T12:00:00.000Z')
  })

  it('falls back to the given date when the input is empty', () => {
    const result = buildSubmissionInput({ ...base, candidateId: 'cand-1', submittedAt: '' }, fallback)
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.data.submittedAt).toBe(fallback)
  })

  it('parses a whole-number hourly rate and rejects invalid rates', () => {
    const good = buildSubmissionInput({ ...base, candidateId: 'cand-1', rateUsd: ' 95 ' }, fallback)
    expect(good.ok).toBe(true)
    if (good.ok) expect(good.data.rateUsd).toBe(95)

    expect(buildSubmissionInput({ ...base, candidateId: 'cand-1', rateUsd: '12.5' }, fallback).ok).toBe(false)
    expect(buildSubmissionInput({ ...base, candidateId: 'cand-1', rateUsd: 'abc' }, fallback).ok).toBe(false)
    expect(buildSubmissionInput({ ...base, candidateId: 'cand-1', rateUsd: '-5' }, fallback).ok).toBe(false)
  })

  it('only maps valid chain and status values', () => {
    const result = buildSubmissionInput(
      { ...base, candidateId: 'cand-1', chain: 'client_imp_v', status: 'reviewing' },
      fallback,
    )
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.data.chain).toBe('client_imp_v')
    expect(result.data.status).toBe('reviewing')

    const invalid = buildSubmissionInput(
      { ...base, candidateId: 'cand-1', chain: 'bogus', status: 'bogus' },
      fallback,
    )
    expect(invalid.ok).toBe(true)
    if (!invalid.ok) return
    expect(invalid.data.chain).toBeUndefined()
    expect(invalid.data.status).toBeUndefined()
  })

  it('maps optional text and recruiter, omitting empty values', () => {
    const result = buildSubmissionInput(
      {
        ...base,
        candidateId: 'cand-1',
        technology: ' React ',
        vendorCompany: 'Vendor Inc',
        implementationPartner: 'IMP',
        clientName: 'Client',
        location: 'Remote',
        feedback: ' Went well ',
        recruiterId: 'user-7',
      },
      fallback,
    )
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.data).toMatchObject({
      technology: 'React',
      vendorCompany: 'Vendor Inc',
      implementationPartner: 'IMP',
      clientName: 'Client',
      location: 'Remote',
      feedback: 'Went well',
      recruiterId: 'user-7',
    })

    const empty = buildSubmissionInput({ ...base, candidateId: 'cand-1' }, fallback)
    expect(empty.ok).toBe(true)
    if (!empty.ok) return
    expect(empty.data.technology).toBeUndefined()
    expect(empty.data.recruiterId).toBeUndefined()
    expect(empty.data.feedback).toBeUndefined()
  })

  it('exposes the canonical chain and status values', () => {
    expect(SUBMISSION_CHAINS).toEqual(['direct_client', 'client_imp_v', 'client_pv_v', 'other'])
    expect(SUBMISSION_STATUSES).toEqual([
      'submitted',
      'reviewing',
      'interview',
      'placed',
      'rejected',
      'withdrawn',
    ])
  })
})

describe('partialCandidateMatches', () => {
  const candidates = [
    { fullName: 'Rahul Sharma' },
    { fullName: 'Priya Patel' },
    { fullName: 'John Smith Jr' },
  ]

  it('finds case-insensitive partial matches in either direction', () => {
    expect(partialCandidateMatches('rahul', candidates)).toEqual(['Rahul Sharma'])
    expect(partialCandidateMatches('SHARMA', candidates)).toEqual(['Rahul Sharma'])
    expect(partialCandidateMatches('John Smith Jr', candidates)).toEqual(['John Smith Jr'])
  })

  it('ignores very short fragments and non-matches', () => {
    expect(partialCandidateMatches('  a ', candidates)).toEqual([])
    expect(partialCandidateMatches('Nobody Here', candidates)).toEqual([])
    expect(partialCandidateMatches('', candidates)).toEqual([])
  })
})

describe('outsideCandidateHref', () => {
  it('encodes the typed name into the my-candidates link', () => {
    expect(outsideCandidateHref('Jane Doe')).toBe('/my-candidates?q=Jane%20Doe')
    expect(outsideCandidateHref('  A & B  ')).toBe('/my-candidates?q=A%20%26%20B')
  })
})

describe('monthOptionLabel', () => {
  it('labels the reset option', () => {
    expect(monthOptionLabel('all')).toBe('All months')
  })

  it('includes the row count for a concrete month', () => {
    const label = monthOptionLabel('2026-11', 5)
    expect(label).toContain('2026-11')
    expect(label).toContain('5')
  })
})

describe('adjacentMonth', () => {
  const months: SubmissionMonth[] = [
    { month: '2026-11', count: 3 },
    { month: '2026-10', count: 1 },
    { month: '2026-09', count: 7 },
  ]

  it('moves to the older month on previous and newer on next', () => {
    expect(adjacentMonth('2026-11', 'previous', months)).toBe('2026-10')
    expect(adjacentMonth('2026-10', 'previous', months)).toBe('2026-09')
    expect(adjacentMonth('2026-10', 'next', months)).toBe('2026-11')
  })

  it('stays at the boundary', () => {
    expect(adjacentMonth('2026-09', 'previous', months)).toBe('2026-09')
    expect(adjacentMonth('2026-11', 'next', months)).toBe('2026-11')
  })

  it('enters the list from all months and resets to all on an empty list', () => {
    expect(adjacentMonth('all', 'next', months)).toBe('2026-11')
    expect(adjacentMonth('all', 'previous', months)).toBe('2026-09')
    expect(adjacentMonth('2026-11', 'next', [])).toBe('all')
  })
})

describe('resolveSubmissionMonth', () => {
  it('defaults a missing or invalid month to all months', () => {
    expect(resolveSubmissionMonth(undefined)).toBe('all')
    expect(resolveSubmissionMonth(null)).toBe('all')
    expect(resolveSubmissionMonth('')).toBe('all')
    expect(resolveSubmissionMonth('bogus')).toBe('all')
    expect(resolveSubmissionMonth('2026-1')).toBe('all')
    expect(resolveSubmissionMonth(202611)).toBe('all')
  })

  it('preserves an explicit month param', () => {
    expect(resolveSubmissionMonth('2026-11')).toBe('2026-11')
    expect(resolveSubmissionMonth('all')).toBe('all')
  })
})
