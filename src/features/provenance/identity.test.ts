import { describe, expect, it } from 'vitest'

import {
  identitiesMatch,
  identityKeys,
  linkedinSlug,
  normalizeEmail,
  normalizeLinkedinUrl,
  normalizePhone,
  primaryIdentityKey,
  sha256Hex,
} from './identity'

describe('portable identity', () => {
  it('normalizes email and phone without merging unrelated values', () => {
    expect(normalizeEmail('  Ada@Example.COM ')).toBe('ada@example.com')
    expect(normalizePhone('+91 99537 85507')).toBe('9953785507')
    expect(normalizePhone('(916) 655-5661')).toBe('9166555661')
    expect(normalizePhone('')).toBe('')
  })

  it('derives keys with resume > email > phone priority', () => {
    expect(
      identityKeys({ fullName: 'Ada', email: 'Ada@Example.com', phone: '+1 916 655 5661', resumeSha256: 'ABC' }),
    ).toEqual(['resume:abc', 'email:ada@example.com', 'phone:9166555661'])
    expect(primaryIdentityKey({ email: 'ada@example.com', phone: '9166555661' })).toBe('email:ada@example.com')
    expect(primaryIdentityKey({ fullName: 'Ada' })).toBeNull()
  })

  it('matches on a shared key even when the primary key differs', () => {
    expect(identitiesMatch({ email: 'ada@example.com' }, { resumeSha256: 'abc', email: 'ADA@example.com' })).toBe(true)
    expect(identitiesMatch({ email: 'ada@example.com' }, { email: 'grace@example.com' })).toBe(false)
    expect(identitiesMatch({ fullName: 'Ada' }, { fullName: 'Ada' })).toBe(false)
  })

  it('derives keys with resume > linkedin > email > phone priority', () => {
    expect(
      identityKeys({
        email: 'ada@example.com',
        phone: '9166555661',
        linkedin: 'https://www.linkedin.com/in/Ada-Lovelace/',
        resumeSha256: 'ABC',
      }),
    ).toEqual([
      'resume:abc',
      'linkedin:ada-lovelace',
      'email:ada@example.com',
      'phone:9166555661',
    ])
    expect(primaryIdentityKey({ linkedin: 'linkedin.com/in/ada-lovelace', email: 'ada@example.com' })).toBe(
      'linkedin:ada-lovelace',
    )
    expect(primaryIdentityKey({ linkedin: 'https://example.com/in/ada' })).toBeNull()
  })

  it('matches on a shared LinkedIn slug even when the URL shape differs', () => {
    expect(
      identitiesMatch(
        { linkedin: 'https://m.linkedin.com/in/Ada-Lovelace/?utm_source=x' },
        { linkedin: 'www.linkedin.com/in/ada-lovelace' },
      ),
    ).toBe(true)
    expect(
      identitiesMatch({ linkedin: 'https://linkedin.com/in/ada-lovelace' }, { linkedin: 'https://linkedin.com/in/grace-hopper' }),
    ).toBe(false)
    expect(identitiesMatch({ linkedin: 'not-a-url' }, { linkedin: 'https://linkedin.com/in/not-a-url' })).toBe(false)
  })

  it('hashes resume content deterministically', async () => {
    expect(await sha256Hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad')
    expect(await sha256Hex('abc')).toBe(await sha256Hex(new TextEncoder().encode('abc')))
    expect(await sha256Hex('abc')).not.toBe(await sha256Hex('abd'))
  })
})

describe('normalizeLinkedinUrl', () => {
  const canonical = 'https://www.linkedin.com/in/ada-lovelace'

  it.each([
    'https://www.linkedin.com/in/ada-lovelace',
    'http://www.linkedin.com/in/ada-lovelace',
    'https://linkedin.com/in/ada-lovelace',
    'https://m.linkedin.com/in/ada-lovelace',
    'https://in.linkedin.com/in/ada-lovelace',
    'https://uk.linkedin.com/in/ada-lovelace/',
    'https://www.linkedin.com/in/Ada-Lovelace/',
    '  https://www.linkedin.com/in/ada-lovelace  ',
    'https://www.linkedin.com/in/ada-lovelace?utm_source=import#about',
    'https://www.linkedin.com/in/ada-lovelace/details/experience/',
    'www.linkedin.com/in/ada-lovelace',
    'linkedin.com/in/ada-lovelace',
    '//www.linkedin.com/in/ada-lovelace',
  ])('canonicalizes %s', (value) => {
    expect(normalizeLinkedinUrl(value)).toBe(canonical)
    expect(linkedinSlug(value)).toBe('ada-lovelace')
  })

  it.each([
    'https://www.linkedin.com/company/acme',
    'https://www.linkedin.com/jobs/view/123',
    'https://www.linkedin.com/school/mit',
    'https://www.linkedin.com/pub/ada-lovelace',
    'https://example.com/in/ada-lovelace',
    'https://linkedin.com.evil.com/in/ada-lovelace',
    'https://notlinkedin.com/in/ada-lovelace',
    'https://www.linkedin.com/in/',
    'https://www.linkedin.com/in',
    'https://www.linkedin.com/in/ada lovelace',
    'https://www.linkedin.com/in/ada.lovelace',
    'ada-lovelace',
    '',
  ])('rejects %s', (value) => {
    expect(normalizeLinkedinUrl(value)).toBe('')
    expect(linkedinSlug(value)).toBe('')
  })

  it('rejects null and undefined', () => {
    expect(normalizeLinkedinUrl(null)).toBe('')
    expect(normalizeLinkedinUrl(undefined)).toBe('')
  })
})
