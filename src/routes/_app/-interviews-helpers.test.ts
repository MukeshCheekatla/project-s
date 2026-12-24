import { describe, expect, it } from 'vitest'

import { buildInterviewMonthOptions } from './-interviews-helpers'

const now = new Date('2026-02-15T00:00:00Z')

describe('buildInterviewMonthOptions', () => {
  it('puts All months first, then recent months newest first with readable labels', () => {
    expect(buildInterviewMonthOptions(now, 'all', 3)).toEqual([
      { value: 'all', label: 'All months' },
      { value: '2026-02', label: 'Feb 2026' },
      { value: '2026-01', label: 'Jan 2026' },
      { value: '2025-12', label: 'Dec 2025' },
    ])
  })

  it('keeps a selected month outside the recent window without duplicating a recent one', () => {
    expect(buildInterviewMonthOptions(now, '2025-10', 2)).toEqual([
      { value: 'all', label: 'All months' },
      { value: '2026-02', label: 'Feb 2026' },
      { value: '2026-01', label: 'Jan 2026' },
      { value: '2025-10', label: 'Oct 2025' },
    ])
    expect(buildInterviewMonthOptions(now, '2026-01', 2)).toEqual([
      { value: 'all', label: 'All months' },
      { value: '2026-02', label: 'Feb 2026' },
      { value: '2026-01', label: 'Jan 2026' },
    ])
  })

  it('defaults to twelve recent months and ignores months that are not YYYY-MM', () => {
    const options = buildInterviewMonthOptions(new Date('2026-12-15T00:00:00Z'), 'bad')
    expect(options).toHaveLength(13)
    expect(options[0]).toEqual({ value: 'all', label: 'All months' })
    expect(options[1]).toEqual({ value: '2026-12', label: 'Dec 2026' })
    expect(options[12]).toEqual({ value: '2026-01', label: 'Jan 2026' })
  })
})
