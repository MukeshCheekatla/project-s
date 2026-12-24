import { describe, expect, it } from 'vitest'

import {
  buildConsultantVendorMatrix,
  conversionRate,
  fillTrendMonths,
  formatPercent,
  formatPeriodChange,
  interviewStatusLabel,
  isMonthKey,
  mergeScoreboard,
  monthKey,
  monthLabel,
  monthRange,
  normaliseLabel,
  orderInterviewFunnel,
  recentMonths,
  shiftMonth,
  type MatrixSourceRow,
  type ScoreboardCountRow,
  type ScoreboardMemberRow,
} from './aggregate'

describe('month bucketing', () => {
  it('accepts only YYYY-MM with a real month', () => {
    expect(isMonthKey('2026-12')).toBe(true)
    expect(isMonthKey('2026-01')).toBe(true)
    expect(isMonthKey('2026-13')).toBe(false)
    expect(isMonthKey('2026-00')).toBe(false)
    expect(isMonthKey('2026-1')).toBe(false)
    expect(isMonthKey('')).toBe(false)
  })

  it('returns UTC [from, to) boundaries', () => {
    const range = monthRange('2026-02')
    expect(range?.from.toISOString()).toBe('2026-02-01T00:00:00.000Z')
    expect(range?.to.toISOString()).toBe('2026-03-01T00:00:00.000Z')
    expect(monthRange('nope')).toBeNull()
  })

  it('derives a month key from a date in UTC', () => {
    expect(monthKey(new Date('2026-12-31T23:59:59Z'))).toBe('2026-12')
    expect(monthKey(new Date('2027-01-01T00:00:00Z'))).toBe('2027-01')
  })

  it('shifts across year boundaries in both directions', () => {
    expect(shiftMonth('2026-12', 1)).toBe('2027-01')
    expect(shiftMonth('2026-01', -1)).toBe('2025-12')
    expect(shiftMonth('2026-06', -14)).toBe('2025-04')
    expect(shiftMonth('bad', 1)).toBe('bad')
  })

  it('lists the trailing months oldest first', () => {
    expect(recentMonths(new Date('2026-02-15T00:00:00Z'), 3)).toEqual([
      '2025-12',
      '2026-01',
      '2026-02',
    ])
  })

  it('labels a month for people, including invalid keys as-is', () => {
    expect(monthLabel('2026-12')).toBe('Dec 2026')
    expect(monthLabel('bad')).toBe('bad')
  })
})

describe('mergeScoreboard', () => {
  const current: ScoreboardMemberRow[] = [
    { userId: 'a', name: 'Asha', role: 'member', submissions: 4, interviews: 2, placements: 1 },
    { userId: 'b', name: 'Ben', role: 'member', submissions: 0, interviews: 0, placements: 0 },
    { userId: 'c', name: 'Cleo', role: 'admin', submissions: 2, interviews: 1, placements: 0 },
  ]
  const previous: ScoreboardCountRow[] = [
    { userId: 'a', submissions: 1, interviews: 3, placements: 0 },
    { userId: 'c', submissions: 5, interviews: 0, placements: 2 },
  ]

  it('keeps zero-activity members and zero-fills a missing previous month', () => {
    const rows = mergeScoreboard(current, previous)
    const ben = rows.find((row) => row.userId === 'b')
    expect(ben).toBeDefined()
    expect(ben?.previous).toEqual({ submissions: 0, interviews: 0, placements: 0 })
    expect(ben?.delta).toEqual({ submissions: 0, interviews: 0, placements: 0 })
  })

  it('computes deltas per metric, including negatives', () => {
    const rows = mergeScoreboard(current, previous)
    const asha = rows.find((row) => row.userId === 'a')
    expect(asha?.delta).toEqual({ submissions: 3, interviews: -1, placements: 1 })
    const cleo = rows.find((row) => row.userId === 'c')
    expect(cleo?.delta).toEqual({ submissions: -3, interviews: 1, placements: -2 })
  })

  it('sorts by submissions, then name', () => {
    const rows = mergeScoreboard(current, previous)
    expect(rows.map((row) => row.userId)).toEqual(['a', 'c', 'b'])
  })
})

describe('conversion helpers', () => {
  it('never divides by zero', () => {
    expect(conversionRate(0, 0)).toBe(0)
    expect(conversionRate(2, 8)).toBe(0.25)
  })

  it('formats ratios as whole percentages', () => {
    expect(formatPercent(0.256)).toBe('26%')
    expect(formatPercent(0)).toBe('0%')
  })
})

describe('formatPeriodChange', () => {
  it('describes a rise from a zero baseline as new, not as an infinite percentage', () => {
    expect(formatPeriodChange(1, 0)).toBe('new')
  })

  it('describes a doubled count as a 100 percent rise', () => {
    expect(formatPeriodChange(2, 1)).toBe('+100%')
  })

  it('describes a drop to zero as a full decline', () => {
    expect(formatPeriodChange(0, 1)).toBe('-100%')
  })

  it('describes an unchanged zero as no change', () => {
    expect(formatPeriodChange(0, 0)).toBe('no change')
  })

  it('describes a halved count as a 50 percent decline', () => {
    expect(formatPeriodChange(1, 2)).toBe('-50%')
  })
})

describe('buildConsultantVendorMatrix', () => {
  const base = {
    consultantId: 'cand-1',
    consultantName: 'Ravi Kumar',
    recruiterId: 'user-1',
  }
  const rows: MatrixSourceRow[] = [
    { ...base, id: 's1', vendor: 'Acme Corp', status: 'submitted', submittedAt: '2026-12-01T10:00:00Z' },
    { ...base, id: 's2', vendor: ' acme  corp ', status: 'interview', submittedAt: '2026-12-05T10:00:00Z' },
    { ...base, id: 's3', vendor: 'Acme Corp', status: 'rejected', submittedAt: '2026-12-03T10:00:00Z' },
    { ...base, id: 's4', vendor: 'Globex', status: 'placed', submittedAt: '2026-12-02T10:00:00Z' },
    {
      id: 's5',
      consultantId: null,
      consultantName: 'Outside Person',
      vendor: 'Acme Corp',
      status: 'submitted',
      submittedAt: '2026-12-04T10:00:00Z',
      recruiterId: null,
    },
  ]

  it('groups case/space variants into one pair and counts them', () => {
    const matrix = buildConsultantVendorMatrix(rows)
    const acme = matrix.find((row) => row.vendor.toLowerCase() === 'acme corp' && row.consultantId === 'cand-1')
    expect(acme?.submissions).toBe(3)
  })

  it('keeps the latest submission status and display text', () => {
    const matrix = buildConsultantVendorMatrix(rows)
    const acme = matrix.find((row) => row.consultantId === 'cand-1' && row.vendor.toLowerCase() === 'acme corp')
    expect(acme?.latestStatus).toBe('interview')
    expect(acme?.latestSubmissionId).toBe('s2')
    expect(acme?.latestAt.toISOString()).toBe('2026-12-05T10:00:00.000Z')
  })

  it('separates different consultants and different vendors', () => {
    const matrix = buildConsultantVendorMatrix(rows)
    expect(matrix).toHaveLength(3)
    const globex = matrix.find((row) => row.vendor === 'Globex')
    expect(globex?.submissions).toBe(1)
    const outside = matrix.find((row) => row.consultantName === 'Outside Person')
    expect(outside?.consultantId).toBeNull()
  })

  it('sorts the busiest pairs first', () => {
    const matrix = buildConsultantVendorMatrix(rows)
    expect(matrix[0]?.submissions).toBe(3)
  })

  it('returns an empty matrix for no rows', () => {
    expect(buildConsultantVendorMatrix([])).toEqual([])
  })

  it('normalises labels for grouping only', () => {
    expect(normaliseLabel('  Acme   Corp ')).toBe('acme corp')
  })
})

describe('fillTrendMonths', () => {
  it('zero-fills missing months in the requested order', () => {
    const filled = fillTrendMonths(
      [
        { bucket: '2026-10-01 00:00:00+00', count: 3, interviews: 1, placed: 1 },
        { bucket: '2026-12-01T00:00:00.000Z', count: 5, interviews: 2, placed: 0 },
      ],
      ['2026-10', '2026-11', '2026-12'],
    )
    expect(filled.map((point) => point.bucket)).toEqual(['2026-10', '2026-11', '2026-12'])
    expect(filled.map((point) => point.count)).toEqual([3, 0, 5])
    expect(filled[1]).toEqual({ bucket: '2026-11', count: 0, interviews: 0, placed: 0 })
  })
})

describe('orderInterviewFunnel', () => {
  it('orders known statuses by pipeline, then unknown ones', () => {
    const ordered = orderInterviewFunnel([
      { status: 'rejected', count: 4 },
      { status: 'scheduled', count: 2 },
      { status: 'mystery', count: 1 },
      { status: 'cleared', count: 3 },
    ])
    expect(ordered.map((row) => row.status)).toEqual([
      'scheduled',
      'cleared',
      'rejected',
      'mystery',
    ])
  })

  it('turns enum values into readable labels', () => {
    expect(interviewStatusLabel('pending_feedback')).toBe('pending feedback')
  })
})
