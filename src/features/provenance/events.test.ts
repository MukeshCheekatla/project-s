import { describe, expect, it } from 'vitest'

import {
  benchReordered,
  consultantUpdated,
  responseLogged,
  submissionCreated,
  submissionSheetUpdated,
  submissionStatusChanged,
} from './events'

describe('provenance event constructors', () => {
  it('builds a one-shot event with its operation key', () => {
    expect(
      submissionCreated({
        submissionId: 'sub-1',
        candidateId: 'c-1',
        requirementId: 'r-1',
        recipient: 'Acme',
        rateUsd: 90,
        status: 'submitted',
        consentEventId: 'ce-1',
      }),
    ).toEqual({
      subjectType: 'submission',
      subjectId: 'sub-1',
      eventType: 'submission.created',
      payload: {
        candidateId: 'c-1',
        requirementId: 'r-1',
        recipient: 'Acme',
        rateUsd: 90,
        status: 'submitted',
        consentEventId: 'ce-1',
      },
      idempotencyKey: 'submission.created:sub-1',
    })
  })

  it('keys transitions by from -> to so a legal A->B->A cycle is not coalesced', () => {
    const event = submissionStatusChanged({
      submissionId: 'sub-1',
      from: 'submitted',
      to: 'reviewing',
      note: null,
    })
    expect(event.idempotencyKey).toBe('submission.status:sub-1:submitted->reviewing')
    expect(event.payload).toEqual({ from: 'submitted', to: 'reviewing', note: null })
  })

  it('derives sorted field lists for value-carrying updates', () => {
    expect(
      consultantUpdated({ candidateId: 'c-1', values: { title: 'Dev', rateUsd: 80 } }).payload,
    ).toEqual({
      fields: ['rateUsd', 'title'],
      values: { title: 'Dev', rateUsd: 80 },
      customFields: {},
      assignedToId: null,
    })
    expect(submissionSheetUpdated({ submissionId: 's-1', values: { rate: '$80' } }).payload).toEqual({
      fields: ['rate'],
      values: { rate: '$80' },
    })
  })

  it('carries the ordered ids for a bench reorder', () => {
    expect(benchReordered({ benchId: 'b-1', orderedIds: ['a', 'b'] }).payload).toEqual({
      count: 2,
      order: 'a,b',
    })
  })

  it('serializes dates in payloads and only sets a key when given one', () => {
    const occurredAt = new Date('2026-12-01T10:00:00.000Z')
    const withoutKey = responseLogged({
      subjectType: 'submission',
      subjectId: 'sub-1',
      channel: 'email',
      direction: 'inbound',
      outcome: 'positive',
      campaignId: null,
      recipientId: null,
      submissionId: 'sub-1',
      rawRef: null,
      occurredAt,
    })
    expect(withoutKey.payload.occurredAt).toBe('2026-12-01T10:00:00.000Z')
    expect('idempotencyKey' in withoutKey).toBe(false)

    const withKey = responseLogged({
      subjectType: 'submission',
      subjectId: 'sub-1',
      channel: 'email',
      direction: 'inbound',
      outcome: 'positive',
      campaignId: null,
      recipientId: null,
      submissionId: 'sub-1',
      rawRef: 'msg-1',
      occurredAt,
      idempotencyKey: 'response.logged:raw:msg-1',
    })
    expect(withKey.idempotencyKey).toBe('response.logged:raw:msg-1')
  })
})
