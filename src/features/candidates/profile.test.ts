import { describe, expect, it } from 'vitest'

import {
  availabilityLabel,
  benchCustomFieldRows,
  formatExperience,
  formatProfileDate,
  formatRate,
  consultantDisplayName,
  humanizeStatus,
  interviewRoundLabel,
  joinName,
  linkedinNameMismatch,
  locationPreferenceLine,
  splitFullName,
  workModeLabel,
} from './profile'

describe('availabilityLabel', () => {
  it.each([
    ['available', 'Available'],
    ['on_project', 'On project'],
    ['on_hold', 'On hold'],
    ['unavailable', 'Unavailable'],
    [null, 'Not on file'],
    ['something_else', 'Not on file'],
  ])('%s -> %s', (value, label) => {
    expect(availabilityLabel(value)).toBe(label)
  })
})

describe('workModeLabel', () => {
  it.each([
    ['remote', 'Remote'],
    ['hybrid', 'Hybrid'],
    ['onsite', 'Onsite'],
    [null, 'Not on file'],
  ])('%s -> %s', (value, label) => {
    expect(workModeLabel(value)).toBe(label)
  })
})

describe('formatRate', () => {
  it('formats a rate and keeps unknown honest', () => {
    expect(formatRate(82)).toBe('$82/hr')
    expect(formatRate(0)).toBe('$0/hr')
    expect(formatRate(null)).toBeNull()
    expect(formatRate(undefined)).toBeNull()
  })
})

describe('formatExperience', () => {
  it('pluralises years', () => {
    expect(formatExperience(1)).toBe('1 year')
    expect(formatExperience(8)).toBe('8 years')
    expect(formatExperience(0)).toBe('0 years')
    expect(formatExperience(null)).toBeNull()
  })
})

describe('formatProfileDate', () => {
  it('formats the ISO day in UTC so every machine shows the same date', () => {
    expect(formatProfileDate('2026-12-08T23:30:00.000Z')).toBe('Dec 8, 2026')
    expect(formatProfileDate('2026-01-01')).toBe('Jan 1, 2026')
  })

  it('returns null for missing or malformed values', () => {
    expect(formatProfileDate(null)).toBeNull()
    expect(formatProfileDate('')).toBeNull()
    expect(formatProfileDate('not-a-date')).toBeNull()
  })
})

describe('humanizeStatus', () => {
  it.each([
    ['on_hold', 'On hold'],
    ['pending_feedback', 'Pending feedback'],
    ['placed', 'Placed'],
    [null, 'Not on file'],
  ])('%s -> %s', (value, label) => {
    expect(humanizeStatus(value)).toBe(label)
  })
})

describe('interviewRoundLabel', () => {
  it.each([
    ['l1', 'L1'],
    ['f2f', 'F2F'],
    ['hr', 'HR'],
    ['screening', 'Screening'],
    ['other', 'Other'],
    [null, 'Not on file'],
  ])('%s -> %s', (value, label) => {
    expect(interviewRoundLabel(value)).toBe(label)
  })
})

describe('locationPreferenceLine', () => {
  it('joins the recorded work-location axes', () => {
    expect(
      locationPreferenceLine({ remoteOnly: true, anywhereUs: true, relocateTo: ['CA', 'NY'] }),
    ).toBe('Remote only \u00b7 Open to onsite anywhere in the US \u00b7 Willing to relocate: CA, NY')
  })

  it('says so when nothing is recorded', () => {
    expect(locationPreferenceLine({})).toBe('No location preference recorded')
    expect(locationPreferenceLine({ relocateTo: [] })).toBe('No location preference recorded')
  })
})

describe('benchCustomFieldRows', () => {
  const fields = [
    { key: 'visa', label: 'Visa', hidden: false },
    { key: 'internal', label: 'Internal note', hidden: true },
    { key: 'rate', label: 'Rate note', hidden: false },
    { key: 'empty', label: 'Empty', hidden: false },
  ]

  it('keeps fields with a value in bench order and drops hidden or empty ones', () => {
    expect(benchCustomFieldRows(fields, { visa: 'H1B', internal: 'secret', rate: '  $70/hr ' })).toEqual([
      { key: 'visa', label: 'Visa', value: 'H1B' },
      { key: 'rate', label: 'Rate note', value: '$70/hr' },
    ])
  })

  it('returns nothing when no field has a value', () => {
    expect(benchCustomFieldRows(fields, {})).toEqual([])
  })
})

describe('linkedinNameMismatch', () => {
  it('matches a hyphenated slug against the name', () => {
    expect(linkedinNameMismatch('Ada Lovelace', 'https://www.linkedin.com/in/ada-lovelace')).toBe(false)
    expect(linkedinNameMismatch('Mary-Jane Watson', 'https://www.linkedin.com/in/mary-jane')).toBe(false)
  })

  it('matches when any single token overlaps', () => {
    expect(linkedinNameMismatch('Ada Lovelace', 'https://www.linkedin.com/in/ada-dev')).toBe(false)
    expect(linkedinNameMismatch('Ada Lovelace', 'https://www.linkedin.com/in/lovelace-ada')).toBe(false)
  })

  it('flags a slug with zero token overlap', () => {
    expect(linkedinNameMismatch('Ada Lovelace', 'https://www.linkedin.com/in/grace-hopper')).toBe(true)
  })

  it('splits camelCase slugs before comparing', () => {
    expect(linkedinNameMismatch('John Smith', 'https://www.linkedin.com/in/johnSmith')).toBe(false)
    expect(linkedinNameMismatch('John Smith', 'https://www.linkedin.com/in/janeSmith')).toBe(false)
    expect(linkedinNameMismatch('John Smith', 'https://www.linkedin.com/in/janeDoe')).toBe(true)
  })

  it('splits digit boundaries and strips digits', () => {
    expect(linkedinNameMismatch('John Smith', 'https://www.linkedin.com/in/john123smith')).toBe(false)
    expect(linkedinNameMismatch('John Smith', 'https://www.linkedin.com/in/jane123doe')).toBe(true)
    expect(linkedinNameMismatch('Ada Lovelace', 'https://www.linkedin.com/in/ada-lovelace-99')).toBe(false)
  })

  it('never warns when the slug or the name is unknown', () => {
    expect(linkedinNameMismatch('Ada Lovelace', null)).toBe(false)
    expect(linkedinNameMismatch('Ada Lovelace', undefined)).toBe(false)
    expect(linkedinNameMismatch('Ada Lovelace', '')).toBe(false)
    expect(linkedinNameMismatch('', 'https://www.linkedin.com/in/grace-hopper')).toBe(false)
    expect(linkedinNameMismatch('A B', 'https://www.linkedin.com/in/grace-hopper')).toBe(false)
  })

  it('never warns for invalid or non-profile LinkedIn URLs', () => {
    expect(linkedinNameMismatch('Ada Lovelace', 'https://www.linkedin.com/company/acme')).toBe(false)
    expect(linkedinNameMismatch('Ada Lovelace', 'https://example.com/in/grace-hopper')).toBe(false)
    expect(linkedinNameMismatch('Ada Lovelace', 'ada-lovelace')).toBe(false)
    expect(linkedinNameMismatch('Ada Lovelace', 'not-a-url')).toBe(false)
  })

  it('drops one-letter name tokens (initials) without inventing a mismatch', () => {
    expect(linkedinNameMismatch('A Lovelace', 'https://www.linkedin.com/in/a-lovelace')).toBe(false)
    expect(linkedinNameMismatch('A Lovelace', 'https://www.linkedin.com/in/grace-hopper')).toBe(true)
  })
})

describe('splitFullName / joinName / consultantDisplayName', () => {
  it('splits first token as first name and the rest as last name', () => {
    expect(splitFullName('Ada Lovelace')).toEqual({ firstName: 'Ada', lastName: 'Lovelace' })
    expect(splitFullName('Mary Jane Watson Parker')).toEqual({
      firstName: 'Mary',
      lastName: 'Jane Watson Parker',
    })
  })

  it('trims and collapses whitespace; single name has empty last name', () => {
    expect(splitFullName('  Ada   Lovelace ')).toEqual({ firstName: 'Ada', lastName: 'Lovelace' })
    expect(splitFullName('Ada')).toEqual({ firstName: 'Ada', lastName: '' })
    expect(splitFullName('')).toEqual({ firstName: '', lastName: '' })
  })

  it('joins first and last with one space', () => {
    expect(joinName({ firstName: 'Ada', lastName: 'Lovelace' })).toBe('Ada Lovelace')
    expect(joinName({ firstName: 'Ada', lastName: '' })).toBe('Ada')
    expect(joinName({ firstName: '', lastName: '' })).toBe('')
  })

  it('prefers stored split names, falls back to fullName', () => {
    expect(
      consultantDisplayName({ firstName: 'Ada', lastName: 'Lovelace', fullName: 'A. Lovelace' }),
    ).toBe('Ada Lovelace')
    expect(consultantDisplayName({ firstName: '', lastName: '', fullName: 'Ada Lovelace' })).toBe(
      'Ada Lovelace',
    )
  })
})
