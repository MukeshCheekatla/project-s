import { describe, expect, it } from 'vitest'

import { formatGaps, formatMatchScore, topReasonFactors } from './-matches-helpers'

describe('formatMatchScore', () => {
  it('shows the score on its 0-100 scale', () => {
    expect(formatMatchScore(82)).toBe('82 / 100')
    expect(formatMatchScore(0)).toBe('0 / 100')
    expect(formatMatchScore(100)).toBe('100 / 100')
  })

  it('rounds and clamps into the scale', () => {
    expect(formatMatchScore(82.4)).toBe('82 / 100')
    expect(formatMatchScore(82.6)).toBe('83 / 100')
    expect(formatMatchScore(105)).toBe('100 / 100')
    expect(formatMatchScore(-5)).toBe('0 / 100')
  })

  it('never renders a non-finite score', () => {
    expect(formatMatchScore(Number.NaN)).toBe('0 / 100')
    expect(formatMatchScore(Number.POSITIVE_INFINITY)).toBe('0 / 100')
  })
})

describe('topReasonFactors', () => {
  it('takes the factor prefix of prefixed reasons, strongest first', () => {
    expect(topReasonFactors(['Skills: Java, Spring Boot', 'Experience: 12 yrs', 'Rate within budget'])).toEqual([
      'Skills',
      'Experience',
    ])
  })

  it('uses prefix-less reasons as their own label', () => {
    expect(topReasonFactors(['Rate within budget', 'Location compatible'])).toEqual([
      'Rate within budget',
      'Location compatible',
    ])
  })

  it('collapses duplicate factors and honours the limit', () => {
    expect(topReasonFactors(['Skills: Java', 'Skills: Kafka', 'Experience: 3 yrs'])).toEqual([
      'Skills',
      'Experience',
    ])
    expect(topReasonFactors(['Skills: Java', 'Experience: 3 yrs'], 1)).toEqual(['Skills'])
  })

  it('skips blanks and handles no reasons', () => {
    expect(topReasonFactors([])).toEqual([])
    expect(topReasonFactors(['', '  ', 'Rate within budget'])).toEqual(['Rate within budget'])
  })
})

describe('formatGaps', () => {
  it('strips the redundant leading Missing from the skills gap', () => {
    expect(formatGaps(['Missing skills: Kafka'])).toEqual(['skills: Kafka'])
  })

  it('passes other gaps through unchanged, trimmed', () => {
    expect(formatGaps(['Visa mismatch: OPT', '  Rate above the job budget  '])).toEqual([
      'Visa mismatch: OPT',
      'Rate above the job budget',
    ])
  })

  it('drops blank gaps', () => {
    expect(formatGaps([])).toEqual([])
    expect(formatGaps(['', '   '])).toEqual([])
  })
})
