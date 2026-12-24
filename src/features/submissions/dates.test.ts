import { describe, expect, it } from 'vitest'

import {
  dateInputToSubmissionDate,
  defaultSubmissionDate,
  todayInputDate,
} from './dates'

describe('defaultSubmissionDate', () => {
  it('uses UTC noon of the same calendar day', () => {
    expect(defaultSubmissionDate(new Date('2026-11-29T23:45:12Z')).toISOString()).toBe(
      '2026-11-29T12:00:00.000Z',
    )
  })

  it('does not shift the day for a late-evening timestamp', () => {
    expect(defaultSubmissionDate(new Date('2026-12-31T23:59:59Z')).toISOString()).toBe(
      '2026-12-31T12:00:00.000Z',
    )
  })
})

describe('todayInputDate', () => {
  it('formats a date input value', () => {
    expect(todayInputDate(new Date('2026-11-29T09:00:00Z'))).toBe('2026-11-29')
  })
})

describe('dateInputToSubmissionDate', () => {
  const fallback = new Date('2026-01-02T12:00:00Z')

  it('converts a picked date to UTC noon', () => {
    expect(dateInputToSubmissionDate('2026-11-29', fallback).toISOString()).toBe(
      '2026-11-29T12:00:00.000Z',
    )
  })

  it('falls back when the date is empty', () => {
    expect(dateInputToSubmissionDate('', fallback)).toBe(fallback)
  })

  it('falls back when the date is invalid', () => {
    expect(dateInputToSubmissionDate('not-a-date', fallback)).toBe(fallback)
  })
})
