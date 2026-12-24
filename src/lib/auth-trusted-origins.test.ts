import { describe, expect, it } from 'vitest'

import { buildTrustedOrigins } from './auth'

const LOCALHOSTS = ['http://localhost:3000', 'http://127.0.0.1:3000']

describe('buildTrustedOrigins', () => {
  it('unset env → localhost origins only', () => {
    expect(buildTrustedOrigins(undefined)).toEqual(LOCALHOSTS)
  })

  it('blank env → localhost origins only', () => {
    expect(buildTrustedOrigins('')).toEqual(LOCALHOSTS)
    expect(buildTrustedOrigins('   ')).toEqual(LOCALHOSTS)
  })

  it('localhost env → deduped localhost origins', () => {
    expect(buildTrustedOrigins('http://localhost:3000')).toEqual(LOCALHOSTS)
    expect(buildTrustedOrigins('http://127.0.0.1:3000')).toEqual([
      'http://127.0.0.1:3000',
      'http://localhost:3000',
    ])
  })

  it('production env → only the configured origin', () => {
    expect(buildTrustedOrigins('https://projects.mailchecker.workers.dev')).toEqual([
      'https://projects.mailchecker.workers.dev',
    ])
  })

  it('malformed env → dropped (empty list, no throw)', () => {
    expect(buildTrustedOrigins('not a url')).toEqual([])
    expect(buildTrustedOrigins('localhost:3000')).toEqual([])
  })
})
