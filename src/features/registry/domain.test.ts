import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  clientFingerprint,
  identityFingerprint,
  normalizeWindow,
  registrySalt,
  teamPseudonym,
  windowsOverlap,
} from './domain'

const salt = 'test-salt'

describe('registry fingerprints', () => {
  it('is deterministic and case-insensitive', () => {
    expect(identityFingerprint('email:Ada@Example.com', salt)).toBe(
      identityFingerprint('email:ada@example.com', salt),
    )
    expect(clientFingerprint('  Acme Vendor ', salt)).toBe(clientFingerprint('acme vendor', salt))
    expect(teamPseudonym('team-1', salt)).toBe(teamPseudonym('team-1', salt))
  })

  it('changes when the salt changes, so fingerprints are not portable secrets', () => {
    expect(identityFingerprint('email:ada@example.com', 'a')).not.toBe(
      identityFingerprint('email:ada@example.com', 'b'),
    )
  })

  it('never contains the raw identity or client name', () => {
    const identity = identityFingerprint('email:ada@example.com', salt)
    const client = clientFingerprint('Acme Vendor', salt)
    expect(identity).toMatch(/^[a-f0-9]{64}$/)
    expect(client).toMatch(/^[a-f0-9]{64}$/)
    expect(identity).not.toContain('ada')
    expect(client).not.toContain('acme')
  })
})

describe('registry windows', () => {
  const window = { start: new Date('2026-11-01T00:00:00.000Z'), end: new Date('2026-12-31T00:00:00.000Z') }

  it('rejects a reversed window', () => {
    expect(() => normalizeWindow(window.end, window.start)).toThrow()
  })

  it('detects overlapping and separate windows', () => {
    expect(
      windowsOverlap(window, {
        start: new Date('2026-12-01T00:00:00.000Z'),
        end: new Date('2027-01-15T00:00:00.000Z'),
      }),
    ).toBe(true)
    expect(
      windowsOverlap(window, {
        start: new Date('2027-01-01T00:00:00.000Z'),
        end: new Date('2027-02-01T00:00:00.000Z'),
      }),
    ).toBe(false)
  })
})

describe('registrySalt resolution', () => {
  const originalAuthUrl = process.env.BETTER_AUTH_URL

  afterEach(() => {
    if (originalAuthUrl === undefined) delete process.env.BETTER_AUTH_URL
    else process.env.BETTER_AUTH_URL = originalAuthUrl
  })

  it('throws in a production-shaped environment when REGISTRY_SALT is missing', () => {
    process.env.BETTER_AUTH_URL = 'https://projects.example.com'
    expect(() => registrySalt({})).toThrow(/REGISTRY_SALT is required in production/)
    expect(() => registrySalt({ REGISTRY_SALT: '   ' })).toThrow(/REGISTRY_SALT is required in production/)
  })

  it('uses the configured salt (trimmed) in production', () => {
    process.env.BETTER_AUTH_URL = 'https://projects.example.com'
    expect(registrySalt({ REGISTRY_SALT: '  shared-prod-salt  ' })).toBe('shared-prod-salt')
  })

  it('falls back to the dev-only salt locally, distinct from any configured salt', () => {
    delete process.env.BETTER_AUTH_URL
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      const fallback = registrySalt({})
      expect(fallback).toBe('projects-dev-registry-salt')
      const configured = registrySalt({ REGISTRY_SALT: 'shared-prod-salt' })
      expect(identityFingerprint('email:ada@example.com', configured)).not.toBe(
        identityFingerprint('email:ada@example.com', fallback),
      )
    } finally {
      warnSpy.mockRestore()
    }
  })
})
