import { describe, expect, it } from 'vitest'

import { sessionCookieAttributes } from './auth'

const base = { httpOnly: true, sameSite: 'lax', path: '/' } as const

describe('sessionCookieAttributes', () => {
  it('production https env → Secure cookie', () => {
    expect(sessionCookieAttributes('https://projects.mailchecker.workers.dev')).toEqual({
      ...base,
      secure: true,
    })
  })

  it('localhost http env → not Secure (local login over http)', () => {
    expect(sessionCookieAttributes('http://localhost:3000')).toEqual({ ...base, secure: false })
    expect(sessionCookieAttributes('http://127.0.0.1:3000')).toEqual({ ...base, secure: false })
  })

  it('unset or blank env → not Secure (local dev shape)', () => {
    expect(sessionCookieAttributes(undefined)).toEqual({ ...base, secure: false })
    expect(sessionCookieAttributes('')).toEqual({ ...base, secure: false })
    expect(sessionCookieAttributes('   ')).toEqual({ ...base, secure: false })
  })

  it('malformed env → Secure (fail-safe)', () => {
    expect(sessionCookieAttributes('not a url')).toEqual({ ...base, secure: true })
  })

  it('non-localhost http and localhost https → Secure', () => {
    expect(sessionCookieAttributes('http://example.com')).toEqual({ ...base, secure: true })
    expect(sessionCookieAttributes('https://localhost:3000')).toEqual({ ...base, secure: true })
  })
})
