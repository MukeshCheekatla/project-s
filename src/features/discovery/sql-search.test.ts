import { describe, expect, it } from 'vitest'

import { decodeCursor, encodeCursor, escapeLike, stateCondition, keysetCondition } from './sql-search'
import { sql } from 'drizzle-orm'

describe('search SQL helpers', () => {
  it('round-trips keyset cursors', () => {
    const cursor = { createdAt: new Date('2026-11-30T10:20:30.000Z'), id: 'job-42' }
    const encoded = encodeCursor(cursor)
    expect(encoded).not.toContain('job-42')
    expect(decodeCursor(encoded)).toEqual(cursor)
  })

  it('rejects malformed cursors', () => {
    expect(decodeCursor('not-a-cursor')).toBeNull()
    expect(decodeCursor('')).toBeNull()
    expect(decodeCursor('not-base64!!')).toBeNull()
  })

  it('escapes ILIKE metacharacters', () => {
    expect(escapeLike('java%_dev')).toBe('java\\%\\_dev')
  })

  it('builds state and keyset predicates from safe parameters', () => {
    expect(stateCondition(sql`location`, 'TX')).toBeDefined()
    expect(stateCondition(sql`location`, '   ')).toBeUndefined()
    expect(keysetCondition(sql`createdAt`, sql`id`, { createdAt: new Date(), id: '1' })).toBeDefined()
    expect(keysetCondition(sql`createdAt`, sql`id`, null)).toBeUndefined()
  })
})
