import { describe, expect, it } from 'vitest'
import { buildFollowUpQueue } from './aggregate'

const NOW = new Date('2026-12-19T09:00:00.000Z')
const DAY = 24 * 60 * 60 * 1000

function daysAgo(days: number): Date {
  return new Date(NOW.getTime() - days * DAY)
}

function submission(overrides: Record<string, unknown> = {}) {
  return {
    id: 'sub-1',
    consultantName: 'Ada Lovelace',
    vendor: 'VendorCo',
    recruiterName: 'Rae',
    status: 'submitted',
    submittedAt: daysAgo(10),
    lastInboundResponseAt: null,
    ...overrides,
  }
}

describe('buildFollowUpQueue', () => {
  it('flags an open submission silent for at least silenceDays', () => {
    const queue = buildFollowUpQueue({ submissions: [submission()], interviews: [], now: NOW })
    expect(queue.counts.staleSubmissions).toBe(1)
    expect(queue.staleSubmissions[0]?.daysWaiting).toBe(10)
    expect(queue.staleSubmissions[0]?.consultantName).toBe('Ada Lovelace')
    expect(queue.staleSubmissions[0]?.vendor).toBe('VendorCo')
  })

  it('includes a submission silent for exactly the threshold', () => {
    const queue = buildFollowUpQueue({
      submissions: [submission({ submittedAt: daysAgo(7) })],
      interviews: [],
      now: NOW,
    })
    expect(queue.counts.staleSubmissions).toBe(1)
  })

  it('resets the silence clock on the last inbound response', () => {
    const queue = buildFollowUpQueue({
      submissions: [submission({ lastInboundResponseAt: daysAgo(2) })],
      interviews: [],
      now: NOW,
    })
    expect(queue.counts.staleSubmissions).toBe(0)
  })

  it('ignores fresh and closed submissions', () => {
    const queue = buildFollowUpQueue({
      submissions: [
        submission({ id: 'fresh', submittedAt: daysAgo(3) }),
        submission({ id: 'placed', status: 'placed', submittedAt: daysAgo(30) }),
        submission({ id: 'rejected', status: 'rejected', submittedAt: daysAgo(30) }),
      ],
      interviews: [],
      now: NOW,
    })
    expect(queue.counts.staleSubmissions).toBe(0)
  })

  it('flags past pending-feedback interviews only', () => {
    const queue = buildFollowUpQueue({
      submissions: [],
      interviews: [
        {
          id: 'int-overdue',
          consultantName: 'Ada Lovelace',
          scheduledAt: daysAgo(3),
          status: 'pending_feedback',
          submissionId: 'sub-1',
        },
        {
          id: 'int-future',
          consultantName: 'Ada Lovelace',
          scheduledAt: daysAgo(-2),
          status: 'pending_feedback',
          submissionId: null,
        },
        {
          id: 'int-done',
          consultantName: 'Ada Lovelace',
          scheduledAt: daysAgo(5),
          status: 'completed',
          submissionId: null,
        },
      ],
      now: NOW,
    })
    expect(queue.counts.overdueFeedback).toBe(1)
    expect(queue.overdueFeedback[0]?.id).toBe('int-overdue')
    expect(queue.overdueFeedback[0]?.daysOverdue).toBe(3)
  })

  it('sorts oldest first and caps the queue', () => {
    const queue = buildFollowUpQueue({
      submissions: [
        submission({ id: 'newer', submittedAt: daysAgo(8) }),
        submission({ id: 'oldest', submittedAt: daysAgo(20) }),
        submission({ id: 'middle', submittedAt: daysAgo(12) }),
      ],
      interviews: [],
      now: NOW,
      limit: 2,
    })
    expect(queue.staleSubmissions.map((row) => row.id)).toEqual(['oldest', 'middle'])
    expect(queue.counts.staleSubmissions).toBe(2)
  })
})
