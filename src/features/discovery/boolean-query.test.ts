import { describe, expect, it } from 'vitest'

import { BooleanQueryError, evaluateBooleanQuery, matchesBooleanQuery, parseBooleanQuery } from './boolean-query'

const doc = 'Senior Java Developer with Spring Boot, Kafka and rabbitmq experience in Texas. Java developer. java developer spring boot microservices'

describe('boolean query language', () => {
  it('treats empty input as no filter', () => {
    expect(parseBooleanQuery('')).toBeNull()
    expect(evaluateBooleanQuery(null, doc)).toBe(true)
  })

  it('matches plain terms case-insensitively', () => {
    expect(matchesBooleanQuery('java', doc)).toBe(true)
    expect(matchesBooleanQuery('python', doc)).toBe(false)
  })

  it('supports quoted phrases and trailing wildcards', () => {
    expect(matchesBooleanQuery('"java developer"', doc)).toBe(true)
    expect(matchesBooleanQuery('micro*', doc)).toBe(true)
    expect(matchesBooleanQuery('micro*', 'nothing here')).toBe(false)
  })

  it('supports AND, OR, NOT and parentheses', () => {
    expect(matchesBooleanQuery('java AND spring', doc)).toBe(true)
    expect(matchesBooleanQuery('java AND python', doc)).toBe(false)
    expect(matchesBooleanQuery('python OR texas', doc)).toBe(true)
    expect(matchesBooleanQuery('java NOT kafka', 'java only')).toBe(true)
    expect(matchesBooleanQuery('java NOT kafka', doc)).toBe(false)
    expect(matchesBooleanQuery('(tx OR texas) AND spring', doc)).toBe(true)
    expect(matchesBooleanQuery('NOT (kafka AND python)', doc)).toBe(true)
  })

  it('implements the captured boolean example', () => {
    const query = '"java developer" AND spring* NOT (kafka AND rabbit* AND python) AND (tx OR texas)'
    expect(matchesBooleanQuery(query, doc)).toBe(true)
    expect(matchesBooleanQuery(query, 'java developer spring kafka rabbit python texas')).toBe(false)
  })

  it('gives NOT tighter precedence than AND, and AND tighter than OR', () => {
    expect(matchesBooleanQuery('python OR java AND spring', doc)).toBe(true)
    expect(matchesBooleanQuery('java AND NOT spring OR python', 'java only')).toBe(true)
  })

  it('searches across multiple fields', () => {
    expect(matchesBooleanQuery('java AND texas', ['Java Developer', 'Austin, TX', 'Texas'])).toBe(true)
  })

  it('rejects malformed queries', () => {
    expect(() => parseBooleanQuery('java AND')).toThrow(BooleanQueryError)
    expect(() => parseBooleanQuery('(java')).toThrow(BooleanQueryError)
    expect(() => parseBooleanQuery('"java')).toThrow(BooleanQueryError)
  })
})
