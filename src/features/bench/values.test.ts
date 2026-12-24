import { describe, expect, it } from 'vitest'

import { parseRate, parseWorkMode, parseYears } from './values'

describe('bench field value parsers', () => {
  it('parses rates out of free text', () => {
    expect(parseRate('$80/hr')).toBe(80)
    expect(parseRate('1,200')).toBe(1200)
    expect(parseRate('80.6')).toBe(81)
    expect(parseRate('negotiable')).toBeNull()
  })

  it('parses whole years', () => {
    expect(parseYears('5 years')).toBe(5)
    expect(parseYears('')).toBeNull()
  })

  it('normalizes work modes', () => {
    expect(parseWorkMode('WFH')).toBe('remote')
    expect(parseWorkMode('Onsite - NYC')).toBe('onsite')
    expect(parseWorkMode('Hybrid')).toBe('hybrid')
    expect(parseWorkMode('')).toBeNull()
  })
})
