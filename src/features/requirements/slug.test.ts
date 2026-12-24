import { describe, expect, it } from 'vitest'

import { slugifyJobTitle } from './service'

describe('slugifyJobTitle', () => {
  it('lowercases and hyphenates a plain title', () => {
    expect(slugifyJobTitle('Senior Java Developer')).toBe('senior-java-developer')
  })

  it('strips diacritics and non-ascii characters', () => {
    expect(slugifyJobTitle('Café Déjà Vu — Zürich')).toBe('cafe-deja-vu-zurich')
    expect(slugifyJobTitle('你好 World')).toBe('world')
  })

  it('turns punctuation runs into single hyphens and trims the ends', () => {
    expect(slugifyJobTitle('  --Hello---World--  ')).toBe('hello-world')
    expect(slugifyJobTitle('C++ & Node.js (Senior): Remote!')).toBe('c-node-js-senior-remote')
  })

  it('keeps digits', () => {
    expect(slugifyJobTitle('Java 17 Developer')).toBe('java-17-developer')
  })

  it('falls back to "job" when nothing slug-safe remains', () => {
    expect(slugifyJobTitle('!!! *** ---')).toBe('job')
    expect(slugifyJobTitle('')).toBe('job')
  })

  it('caps at 60 chars on the last hyphen boundary', () => {
    const slug = slugifyJobTitle('abcdefghij '.repeat(10))
    expect(slug).toBe(Array(5).fill('abcdefghij').join('-'))
    expect(slug.length).toBeLessThanOrEqual(60)
    expect(slug.endsWith('-')).toBe(false)
  })

  it('hard-caps a single over-long word at 60 chars', () => {
    expect(slugifyJobTitle('a'.repeat(80))).toBe('a'.repeat(60))
  })
})
