import { describe, expect, it } from 'vitest'
import {
  SUBMISSION_TRANSITIONS,
  canTransition,
  consentAllowsSubmission,
  isDuplicateSubmission,
  type ConsentScope,
  type SubmissionStatus,
} from './domain'

const ALL_STATUSES: SubmissionStatus[] = [
  'submitted',
  'reviewing',
  'interview',
  'placed',
  'rejected',
  'withdrawn',
]

describe('SUBMISSION_TRANSITIONS', () => {
  it('lists exactly the legal next statuses for every status', () => {
    expect(SUBMISSION_TRANSITIONS).toEqual({
      submitted: ['reviewing', 'interview', 'rejected', 'withdrawn'],
      reviewing: ['interview', 'placed', 'rejected', 'withdrawn'],
      interview: ['placed', 'rejected', 'withdrawn'],
      placed: [],
      rejected: [],
      withdrawn: [],
    })
  })

  it('defines an entry for every status', () => {
    expect(Object.keys(SUBMISSION_TRANSITIONS).sort()).toEqual([...ALL_STATUSES].sort())
  })
})

describe('canTransition', () => {
  const legal: Array<[SubmissionStatus, SubmissionStatus]> = [
    ['submitted', 'reviewing'],
    ['submitted', 'interview'],
    ['submitted', 'rejected'],
    ['submitted', 'withdrawn'],
    ['reviewing', 'interview'],
    ['reviewing', 'placed'],
    ['reviewing', 'rejected'],
    ['reviewing', 'withdrawn'],
    ['interview', 'placed'],
    ['interview', 'rejected'],
    ['interview', 'withdrawn'],
  ]

  it.each(legal)('allows %s -> %s', (from, to) => {
    expect(canTransition(from, to)).toBe(true)
  })

  const illegal: Array<[SubmissionStatus, SubmissionStatus]> = [
    ['submitted', 'submitted'],
    ['submitted', 'placed'],
    ['reviewing', 'submitted'],
    ['reviewing', 'reviewing'],
    ['interview', 'submitted'],
    ['interview', 'reviewing'],
    ['interview', 'interview'],
    ['placed', 'submitted'],
    ['placed', 'reviewing'],
    ['placed', 'interview'],
    ['rejected', 'submitted'],
    ['withdrawn', 'submitted'],
  ]

  it.each(illegal)('rejects %s -> %s', (from, to) => {
    expect(canTransition(from, to)).toBe(false)
  })

  it.each(['placed', 'rejected', 'withdrawn'] as SubmissionStatus[])(
    'treats %s as terminal (no transition to any status)',
    (terminal) => {
      for (const to of ALL_STATUSES) {
        expect(canTransition(terminal, to)).toBe(false)
      }
    },
  )
})

describe('consentAllowsSubmission', () => {
  const validFrom = new Date('2026-01-01T00:00:00.000Z')
  const validUntil = new Date('2026-03-01T00:00:00.000Z')
  const at = new Date('2026-02-01T00:00:00.000Z')

  const baseConsent = {
    scope: 'submission' as ConsentScope,
    validFrom,
    validUntil: null,
    recipient: '  Acme Corp  ',
    rateUsd: 120,
  }
  const baseInput = { recipient: 'acme corp', rateUsd: 120, at }

  it('allows a matching submission-scoped consent', () => {
    expect(consentAllowsSubmission(baseConsent, baseInput)).toBe(true)
  })

  it('allows submission when consent specifies no rate', () => {
    expect(
      consentAllowsSubmission({ ...baseConsent, rateUsd: null }, { ...baseInput, rateUsd: 999 }),
    ).toBe(true)
  })

  it('rejects representation-only consent', () => {
    expect(consentAllowsSubmission({ ...baseConsent, scope: 'representation' }, baseInput)).toBe(
      false,
    )
  })

  it('rejects a mismatched recipient', () => {
    expect(consentAllowsSubmission(baseConsent, { ...baseInput, recipient: 'other vendor' })).toBe(
      false,
    )
  })

  it('matches recipient case-insensitively after trimming', () => {
    expect(
      consentAllowsSubmission(
        { ...baseConsent, recipient: 'Acme Corp' },
        { ...baseInput, recipient: '  acme CORP  ' },
      ),
    ).toBe(true)
  })

  it('rejects the wrong rate when consent specifies one', () => {
    expect(consentAllowsSubmission(baseConsent, { ...baseInput, rateUsd: 119 })).toBe(false)
  })

  it('rejects a submission before validFrom', () => {
    expect(
      consentAllowsSubmission(baseConsent, { ...baseInput, at: new Date(validFrom.getTime() - 1) }),
    ).toBe(false)
  })

  it('allows a submission exactly at validFrom', () => {
    expect(consentAllowsSubmission(baseConsent, { ...baseInput, at: validFrom })).toBe(true)
  })

  it('rejects a submission after validUntil', () => {
    expect(
      consentAllowsSubmission(
        { ...baseConsent, validUntil },
        { ...baseInput, at: new Date(validUntil.getTime() + 1) },
      ),
    ).toBe(false)
  })

  it('allows a submission exactly at validUntil', () => {
    expect(consentAllowsSubmission({ ...baseConsent, validUntil }, { ...baseInput, at: validUntil })).toBe(
      true,
    )
  })

  it('allows a submission inside the validity window', () => {
    expect(consentAllowsSubmission({ ...baseConsent, validUntil }, baseInput)).toBe(true)
  })
})

describe('isDuplicateSubmission', () => {
  const candidateId = 'cand-1'
  const requirementId = 'req-1'

  it('returns false when there are no submissions', () => {
    expect(isDuplicateSubmission([], candidateId, requirementId)).toBe(false)
  })

  it.each(['submitted', 'reviewing', 'interview', 'placed'] as SubmissionStatus[])(
    'flags a matching %s submission as a duplicate',
    (status) => {
      expect(
        isDuplicateSubmission([{ candidateId, requirementId, status }], candidateId, requirementId),
      ).toBe(true)
    },
  )

  it.each(['rejected', 'withdrawn'] as SubmissionStatus[])(
    'does not flag a matching %s submission as a duplicate',
    (status) => {
      expect(
        isDuplicateSubmission([{ candidateId, requirementId, status }], candidateId, requirementId),
      ).toBe(false)
    },
  )

  it('does not flag a submission for a different candidate', () => {
    expect(
      isDuplicateSubmission(
        [{ candidateId: 'cand-2', requirementId, status: 'submitted' }],
        candidateId,
        requirementId,
      ),
    ).toBe(false)
  })

  it('does not flag a submission for a different requirement', () => {
    expect(
      isDuplicateSubmission(
        [{ candidateId, requirementId: 'req-2', status: 'submitted' }],
        candidateId,
        requirementId,
      ),
    ).toBe(false)
  })

  it('flags a match even when other submissions are present', () => {
    expect(
      isDuplicateSubmission(
        [
          { candidateId: 'cand-2', requirementId: 'req-2', status: 'submitted' },
          { candidateId, requirementId, status: 'interview' },
        ],
        candidateId,
        requirementId,
      ),
    ).toBe(true)
  })
})
