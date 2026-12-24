import { describe, expect, it } from 'vitest'

import { nextDuplicateName, sortAlerts } from './-alerts-helpers'

describe('nextDuplicateName', () => {
  it('returns the base name when it is free', () => {
    expect(nextDuplicateName([], 'Java remote')).toBe('Java remote')
    expect(nextDuplicateName(['Other alert'], 'Java remote')).toBe('Java remote')
  })

  it('appends copy when the base name is taken', () => {
    expect(nextDuplicateName(['Java remote'], 'Java remote')).toBe('Java remote copy')
  })

  it('increments the suffix when copy names are taken', () => {
    expect(
      nextDuplicateName(['Java remote', 'Java remote copy'], 'Java remote'),
    ).toBe('Java remote copy 2')
    expect(
      nextDuplicateName(
        ['Java remote', 'Java remote copy', 'Java remote copy 2'],
        'Java remote',
      ),
    ).toBe('Java remote copy 3')
  })

  it('trims the base and existing names', () => {
    expect(nextDuplicateName([], '  Java remote  ')).toBe('Java remote')
    expect(nextDuplicateName(['  Java remote  '], 'Java remote')).toBe('Java remote copy')
    expect(nextDuplicateName(['Java remote'], '  Java remote ')).toBe('Java remote copy')
  })

  it('duplicates a copy name by appending copy again', () => {
    expect(nextDuplicateName(['Java remote copy'], 'Java remote copy')).toBe(
      'Java remote copy copy',
    )
  })
})

describe('sortAlerts', () => {
  const alert = (name: string, matchCount: number, createdAt: string) => ({
    name,
    matchCount,
    createdAt,
  })

  it('preserves input order for newest', () => {
    const alerts = [
      alert('Oldest', 9, '2026-01-01T00:00:00.000Z'),
      alert('Newest', 0, '2026-03-01T00:00:00.000Z'),
      alert('Middle', 5, '2026-02-01T00:00:00.000Z'),
    ]
    expect(sortAlerts(alerts, 'newest').map((a) => a.name)).toEqual([
      'Oldest',
      'Newest',
      'Middle',
    ])
  })

  it('sorts mostMatches by matchCount desc, breaking ties newest first', () => {
    const alerts = [
      alert('Few', 1, '2026-03-01T00:00:00.000Z'),
      alert('Many older', 10, '2026-01-01T00:00:00.000Z'),
      alert('Many newer', 10, '2026-02-01T00:00:00.000Z'),
      alert('None', 0, '2026-04-01T00:00:00.000Z'),
    ]
    expect(sortAlerts(alerts, 'mostMatches').map((a) => a.name)).toEqual([
      'Many newer',
      'Many older',
      'Few',
      'None',
    ])
  })

  it('keeps input order when matchCount and createdAt both tie (stable)', () => {
    const alerts = [
      alert('First', 3, '2026-01-01T00:00:00.000Z'),
      alert('Second', 3, '2026-01-01T00:00:00.000Z'),
      alert('Third', 3, '2026-01-01T00:00:00.000Z'),
    ]
    expect(sortAlerts(alerts, 'mostMatches').map((a) => a.name)).toEqual([
      'First',
      'Second',
      'Third',
    ])
  })

  it('sorts name A-Z case-insensitively', () => {
    const alerts = [
      alert('gamma', 0, '2026-01-01T00:00:00.000Z'),
      alert('Alpha', 0, '2026-01-02T00:00:00.000Z'),
      alert('beta', 0, '2026-01-03T00:00:00.000Z'),
    ]
    expect(sortAlerts(alerts, 'name').map((a) => a.name)).toEqual([
      'Alpha',
      'beta',
      'gamma',
    ])
  })

  it('never mutates the input array and always returns a new one', () => {
    const alerts = [
      alert('Bravo', 1, '2026-01-01T00:00:00.000Z'),
      alert('Alpha', 5, '2026-01-02T00:00:00.000Z'),
    ]
    for (const key of ['newest', 'mostMatches', 'name'] as const) {
      const result = sortAlerts(alerts, key)
      expect(result).not.toBe(alerts)
      expect(alerts.map((a) => a.name)).toEqual(['Bravo', 'Alpha'])
    }
  })

  it('handles empty and single-item lists', () => {
    expect(sortAlerts([], 'mostMatches')).toEqual([])
    const one = [alert('Solo', 2, '2026-01-01T00:00:00.000Z')]
    expect(sortAlerts(one, 'name').map((a) => a.name)).toEqual(['Solo'])
  })
})
