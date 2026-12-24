import { describe, expect, it } from 'vitest'

import { summarizeRateAmounts } from './service'

describe('summarizeRateAmounts', () => {
  it('returns an honest empty summary with no invented numbers', () => {
    expect(summarizeRateAmounts([])).toEqual({ count: 0, min: null, p25: null, median: null, max: null })
  })

  it('summarizes three rates with the middle value as median', () => {
    expect(summarizeRateAmounts([100, 80, 90])).toEqual({ count: 3, min: 80, p25: 80, median: 90, max: 100 })
  })

  it('averages the two middle values for an even-sized pool', () => {
    expect(summarizeRateAmounts([40, 10, 30, 20])).toEqual({ count: 4, min: 10, p25: 10, median: 25, max: 40 })
  })
})
