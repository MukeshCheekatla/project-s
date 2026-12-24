import { describe, expect, it } from 'vitest'

import { matchesAlert, type AlertCriteria } from './matching'
import type { JobProfile } from '../discovery'

const job: JobProfile = {
  id: 'j1',
  title: 'Senior Java Developer',
  skills: ['Java', 'Spring Boot'],
  location: 'Alpharetta, GA',
  workMode: 'hybrid',
  workAuthorization: 'H1B, GC',
  experienceYears: 10,
  rateUsd: 90,
  description: 'Java developer with spring boot',
  clientName: 'Acme',
  employmentType: 'c2c',
}

const alert = (overrides: Partial<AlertCriteria> = {}): AlertCriteria => ({ query: '', filters: {}, ...overrides })

describe('alert matching', () => {
  it('matches a boolean query over the requirement fields', () => {
    expect(matchesAlert(job, alert({ query: 'java AND spring* NOT python' }))).toBe(true)
    expect(matchesAlert(job, alert({ query: 'java AND python' }))).toBe(false)
  })

  it('applies structured filters without a query', () => {
    expect(matchesAlert(job, alert({ filters: { state: 'GA', visa: 'H1B', experienceMin: 8, rateMin: 80 } }))).toBe(true)
    expect(matchesAlert(job, alert({ filters: { workMode: 'remote' } }))).toBe(false)
    expect(matchesAlert(job, alert({ filters: { employmentType: 'w2' } }))).toBe(false)
    expect(matchesAlert(job, alert({ filters: { state: 'TX' } }))).toBe(false)
    expect(matchesAlert(job, alert({ filters: { rateMin: 100 } }))).toBe(false)
  })

  it('applies the city filter case-insensitively', () => {
    expect(matchesAlert(job, alert({ filters: { city: 'Alpharetta' } }))).toBe(true)
    expect(matchesAlert(job, alert({ filters: { city: 'alpharetta' } }))).toBe(true)
    expect(matchesAlert(job, alert({ filters: { city: '  ALPHARETTA ' } }))).toBe(true)
    expect(matchesAlert(job, alert({ filters: { city: 'Atlanta' } }))).toBe(false)
    expect(matchesAlert(job, alert({ filters: { city: 'any' } }))).toBe(true)
    expect(matchesAlert(job, alert({ filters: { city: '' } }))).toBe(true)
    expect(matchesAlert({ ...job, location: null }, alert({ filters: { city: 'Alpharetta' } }))).toBe(false)
    expect(matchesAlert({ ...job, location: 'GA' }, alert({ filters: { city: 'Alpharetta' } }))).toBe(false)
    expect(matchesAlert({ ...job, location: 'New York, NY' }, alert({ filters: { city: 'new york' } }))).toBe(true)
  })

  it('rejects an invalid boolean query rather than silently matching everything', () => {
    expect(() => matchesAlert(job, alert({ query: 'java AND' }))).toThrow()
  })
})
