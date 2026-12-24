import { describe, expect, it } from 'vitest'

import { projectPublicConsultant, projectPublicConsultantDetail } from './public'

const row = {
  id: 'cand-1',
  teamId: 'team-secret',
  benchId: 'bench-secret',
  createdById: 'owner-secret',
  assignedToId: 'recruiter-1',
  fullName: 'Ada Lovelace',
  firstName: 'Ada',
  lastName: 'Lovelace',
  title: 'Senior Java Developer',
  skills: ['Java', 'Spring Boot'],
  location: 'Dallas, TX',
  relocateTo: ['TX'],
  anywhereUs: false,
  remoteOnly: false,
  interviewRemoteOk: true,
  interviewOnsiteOk: false,
  workAuthorization: 'H1B',
  workAuthorizationConfirmedAt: new Date(),
  experienceYears: 8,
  rateUsd: 85,
  rateConfirmedAt: new Date(),
  companyName: 'Acme Staffing',
  linkedinUrl: 'https://linkedin.example.test/ada-secret',
  email: 'ada-secret@example.test',
  phone: '5550100000',
  workMode: 'hybrid' as const,
  availability: 'available' as const,
  availabilityConfirmedAt: new Date(),
  publicVisibleAt: new Date('2026-12-02T00:00:00Z'),
  notes: 'private note',
  customFields: { secret: 'value' },
  identityKey: 'identity-secret',
  claimedById: null,
  claimTokenHash: null,
  claimTokenExpiresAt: null,
  source: 'resume',
  version: 3,
  position: 7,
  createdAt: new Date('2026-01-01T00:00:00Z'),
  updatedAt: new Date('2026-12-01T00:00:00Z'),
  assigneeName: 'Sales Recruiter',
  assigneeEmail: 'sales@example.test',
  isActiveMember: true,
}

describe('projectPublicConsultant', () => {
  it('keeps only marketable profile fields', () => {
    const view = projectPublicConsultant(row)
    expect(view).toEqual({
      id: 'cand-1',
      fullName: 'Ada Lovelace',
      firstName: 'Ada',
      lastName: 'Lovelace',
      title: 'Senior Java Developer',
      skills: ['Java', 'Spring Boot'],
      location: 'Dallas, TX',
      workMode: 'hybrid',
      workAuthorization: 'H1B',
      experienceYears: 8,
      rateUsd: 85,
      availability: 'available',
      relocateTo: ['TX'],
      anywhereUs: false,
      remoteOnly: false,
      updatedAt: '2026-12-01T00:00:00.000Z',
    })
  })

  it('never leaks private/internal fields', () => {
    const view = projectPublicConsultant(row) as Record<string, unknown>
    for (const key of [
      'teamId', 'benchId', 'createdById', 'assignedToId', 'notes',
      'customFields', 'identityKey', 'source', 'version', 'position', 'publicVisibleAt',
      'assigneeName', 'assigneeEmail', 'isActiveMember', 'interviewRemoteOk', 'linkedinUrl', 'email', 'phone',
    ]) {
      expect(view).not.toHaveProperty(key)
    }
    expect(JSON.stringify(view)).not.toContain('private note')
    expect(JSON.stringify(view)).not.toContain('identity-secret')
    expect(JSON.stringify(view)).not.toContain('ada-secret@example.test')
    expect(JSON.stringify(view)).not.toContain('5550100000')
  })
})

describe('projectPublicConsultantDetail', () => {
  it('adds only the assigned recruiter contact (no company, no private fields)', () => {
    const detail = projectPublicConsultantDetail(row)
    expect(detail).not.toHaveProperty('companyName')
    expect(detail.recruiter).toEqual({ name: 'Sales Recruiter', email: 'sales@example.test' })
  })

  it('tolerates a missing assignee', () => {
    const detail = projectPublicConsultantDetail({ ...row, assigneeName: null, assigneeEmail: null, isActiveMember: false })
    expect(detail.recruiter).toBeNull()
  })

  it('hides the recruiter contact when the assignee is no longer a team member', () => {
    const detail = projectPublicConsultantDetail({ ...row, isActiveMember: false })
    expect(detail.recruiter).toBeNull()
    // Fail closed when membership was never resolved for the row.
    const unresolved = projectPublicConsultantDetail({ ...row, isActiveMember: undefined })
    expect(unresolved.recruiter).toBeNull()
  })
})
