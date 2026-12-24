import { describe, expect, it } from 'vitest'
import { RATE_WINDOW } from '../../lib/rate-limit'
import {
  CANDIDATE_CREATE_LIMIT_PER_HOUR,
  CANDIDATE_CREATE_WINDOW_MS,
  CANDIDATE_IMPORT_LIMIT_PER_TEAM_PER_DAY,
  CANDIDATE_IMPORT_LIMIT_PER_USER_PER_DAY,
  CANDIDATE_IMPORT_WINDOW_MS,
  CANDIDATE_PREVIEW_LIMIT_PER_HOUR,
  CANDIDATE_PREVIEW_WINDOW_MS,
  CANDIDATE_PUBLIC_CONSULTANT_DETAIL_LIMIT_PER_HOUR,
  CANDIDATE_PUBLIC_CONSULTANT_DETAIL_WINDOW_MS,
  CANDIDATE_PUBLIC_CONSULTANT_LIST_LIMIT_PER_HOUR,
  CANDIDATE_PUBLIC_CONSULTANT_LIST_WINDOW_MS,
  candidateCreateRateLimitKey,
  candidatePreviewRateLimitKey,
  candidatePublicConsultantDetailRateLimitKey,
  candidatePublicConsultantListRateLimitKey,
  candidateImportTeamRateLimitKey,
  candidateImportUserRateLimitKey,
  createCandidateSchema,
  createVersionedConsultantSchema,
  importCandidatesSchema,
  listCandidatesSchema,
  parseSpreadsheetSchema,
  saveImportProfileSchema,
} from './functions'
import { candidatePatchSchema } from './edit-functions'

describe('listCandidatesSchema (server-boundary validation)', () => {
  it('defaults q and availability, and trims q', () => {
    expect(listCandidatesSchema.parse({})).toEqual({ q: '', availability: 'all' })
    expect(listCandidatesSchema.parse({ q: '  java  ' }).q).toBe('java')
  })

  it('accepts benchId and assignedTo within caps', () => {
    const parsed = listCandidatesSchema.parse({ benchId: 'bench-1', assignedTo: 'me', availability: 'available' })
    expect(parsed.benchId).toBe('bench-1')
    expect(parsed.assignedTo).toBe('me')
  })

  it('rejects oversized q, unknown availability and empty benchId', () => {
    expect(() => listCandidatesSchema.parse({ q: 'x'.repeat(201) })).toThrow()
    expect(() => listCandidatesSchema.parse({ availability: 'bogus' })).toThrow()
    expect(() => listCandidatesSchema.parse({ benchId: '' })).toThrow()
    expect(() => listCandidatesSchema.parse({ assignedTo: 'x'.repeat(121) })).toThrow()
  })
})

describe('parseSpreadsheetSchema (bounded upload)', () => {
  it('accepts a minimal workbook payload', () => {
    expect(parseSpreadsheetSchema.parse({ base64: 'x'.repeat(16) }).base64).toHaveLength(16)
  })

  it('rejects undersized payloads and anything over the 20M char cap', () => {
    expect(() => parseSpreadsheetSchema.parse({ base64: 'short' })).toThrow()
    expect(() => parseSpreadsheetSchema.parse({ base64: 'x'.repeat(20_000_001) })).toThrow()
  })
})

describe('createCandidateSchema customFields caps', () => {
  const base = { benchId: 'bench-1', fullName: 'Ada Lovelace', title: 'Engineer', skills: ['TypeScript'] }

  it('accepts a small customFields record', () => {
    expect(createCandidateSchema.parse({ ...base, customFields: { visa: 'H1B' } }).customFields).toEqual({ visa: 'H1B' })
  })

  it('rejects more than 50 keys, long keys and long values', () => {
    const many = Object.fromEntries(Array.from({ length: 51 }, (_, i) => ['field' + i, 'v']))
    expect(() => createCandidateSchema.parse({ ...base, customFields: many })).toThrow()
    expect(() => createCandidateSchema.parse({ ...base, customFields: { ['k'.repeat(121)]: 'v' } })).toThrow()
    expect(() => createCandidateSchema.parse({ ...base, customFields: { visa: 'x'.repeat(2001) } })).toThrow()
  })
})
describe('consultant LinkedIn identity schema fields', () => {
  const base = { benchId: 'bench-1', fullName: 'Ada Lovelace', title: 'Engineer', skills: ['TypeScript'] }
  const versionedBase = { ...base, source: 'paste', resumeText: 'Ada resume' }

  it('accepts linkedin/email/phone on plain and versioned create', () => {
    const parsed = createCandidateSchema.parse({
      ...base,
      linkedinUrl: 'https://m.linkedin.com/in/Ada-Lovelace/',
      email: 'ada@example.com',
      phone: '9166555661',
    })
    expect(parsed.linkedinUrl).toContain('m.linkedin.com')
    expect(parsed.email).toBe('ada@example.com')
    expect(
      createVersionedConsultantSchema.parse({ ...versionedBase, linkedinUrl: 'linkedin.com/in/ada-lovelace' })
        .linkedinUrl,
    ).toBe('linkedin.com/in/ada-lovelace')
  })

  it('rejects a non-profile or non-LinkedIn URL on both schemas', () => {
    for (const linkedinUrl of ['https://example.com/in/ada', 'https://www.linkedin.com/company/acme']) {
      expect(() => createCandidateSchema.parse({ ...base, linkedinUrl })).toThrow()
      expect(() => createVersionedConsultantSchema.parse({ ...versionedBase, linkedinUrl })).toThrow()
    }
    expect(() => createCandidateSchema.parse({ ...base, email: 'not-an-email' })).toThrow()
  })

  it('keeps the fields optional and accepts an empty string', () => {
    expect(createCandidateSchema.parse(base).linkedinUrl).toBeUndefined()
    expect(createCandidateSchema.parse({ ...base, linkedinUrl: '' }).linkedinUrl).toBe('')
    expect(createVersionedConsultantSchema.parse(versionedBase).linkedinUrl).toBeUndefined()
  })
})

describe('candidatePatchSchema LinkedIn (edit path)', () => {
  it('accepts valid LinkedIn profile URLs and keeps them on the patch', () => {
    expect(candidatePatchSchema.parse({ id: 'c1', linkedinUrl: 'https://www.linkedin.com/in/ada-lovelace' }).linkedinUrl).toBe('https://www.linkedin.com/in/ada-lovelace')
    expect(candidatePatchSchema.parse({ id: 'c1', linkedinUrl: 'linkedin.com/in/ada-lovelace' }).linkedinUrl).toBe('linkedin.com/in/ada-lovelace')
    expect(candidatePatchSchema.parse({ id: 'c1', linkedinUrl: 'https://m.linkedin.com/in/Ada-Lovelace/' }).linkedinUrl).toContain('m.linkedin.com')
  })

  it('rejects non-LinkedIn and non-profile URLs and oversized values', () => {
    for (const linkedinUrl of ['https://example.com/in/ada', 'https://www.linkedin.com/company/acme']) {
      expect(() => candidatePatchSchema.parse({ id: 'c1', linkedinUrl })).toThrow()
    }
    expect(() => candidatePatchSchema.parse({ id: 'c1', linkedinUrl: 'https://www.linkedin.com/in/' + 'a'.repeat(300) })).toThrow()
  })

  it('allows clearing: empty string and null pass, omitted stays undefined', () => {
    expect(candidatePatchSchema.parse({ id: 'c1', linkedinUrl: '' }).linkedinUrl).toBe('')
    expect(candidatePatchSchema.parse({ id: 'c1', linkedinUrl: null }).linkedinUrl).toBeNull()
    expect(candidatePatchSchema.parse({ id: 'c1' }).linkedinUrl).toBeUndefined()
  })
})

describe('importCandidatesSchema bounds', () => {
  const valid = {
    headers: ['Full Name', 'Title'],
    rows: [['Ada Lovelace', 'Java']],
    mapping: { 'Full Name': 'fullName', Title: 'title' },
    newBenchName: 'Imported',
  }

  it('accepts a small bounded import', () => {
    expect(importCandidatesSchema.parse(valid).rows).toHaveLength(1)
  })

  it('rejects oversized headers, rows, cells and mappings', () => {
    expect(() => importCandidatesSchema.parse({ ...valid, headers: Array.from({ length: 201 }, () => 'H') })).toThrow()
    expect(() => importCandidatesSchema.parse({ ...valid, rows: Array.from({ length: 5001 }, () => ['Ada', 'Java']) })).toThrow()
    expect(() => importCandidatesSchema.parse({ ...valid, rows: [['x'.repeat(5001), 'Java']] })).toThrow()
    expect(() => importCandidatesSchema.parse({ ...valid, mapping: { ['k'.repeat(201)]: 'fullName' } })).toThrow()
  })

  it('still requires a target bench', () => {
    expect(() => importCandidatesSchema.parse({ headers: valid.headers, rows: [], mapping: {} })).toThrow()
  })
})

describe('saveImportProfileSchema bounds', () => {
  it('rejects oversized signature and unbounded records', () => {
    const base = { name: 'P', signature: 'sig', mapping: { A: 'fullName' } }
    expect(saveImportProfileSchema.parse(base).name).toBe('P')
    expect(() => saveImportProfileSchema.parse({ ...base, signature: 'x'.repeat(5001) })).toThrow()
    expect(() => saveImportProfileSchema.parse({ ...base, mapping: { A: 'x'.repeat(121) } })).toThrow()
  })
})

// Handlers are server fns and are not invoked here (that would also consume
// the process-wide in-memory limiter); pin the keys/limits they enforce.
describe('candidate creation/import/preview/public-consultant rate limits', () => {
  it('builds the per-user create, per-user/per-team import and per-user preview keys', () => {
    expect(candidateCreateRateLimitKey('user-1')).toBe('candidate:create:user-1')
    expect(candidateImportUserRateLimitKey('user-1')).toBe('candidate:import:user:user-1')
    expect(candidateImportTeamRateLimitKey('team-1')).toBe('candidate:import:team:team-1')
    expect(candidatePreviewRateLimitKey('user-1')).toBe('candidate:preview:user-1')
  })

  it('uses generous limits over an hour (create) and a day (imports)', () => {
    expect(CANDIDATE_CREATE_LIMIT_PER_HOUR).toBe(300)
    expect(CANDIDATE_CREATE_WINDOW_MS).toBe(RATE_WINDOW.hour)
    expect(CANDIDATE_IMPORT_LIMIT_PER_USER_PER_DAY).toBe(30)
    expect(CANDIDATE_IMPORT_LIMIT_PER_TEAM_PER_DAY).toBe(100)
    expect(CANDIDATE_IMPORT_WINDOW_MS).toBe(24 * RATE_WINDOW.hour)
  })

  it('caps workbook preview/parse at 60/hour/user because each call parses up to 20MB', () => {
    expect(CANDIDATE_PREVIEW_LIMIT_PER_HOUR).toBe(60)
    expect(CANDIDATE_PREVIEW_WINDOW_MS).toBe(RATE_WINDOW.hour)
  })

  it('builds per-IP public consultant detail/list keys', () => {
    expect(candidatePublicConsultantDetailRateLimitKey('1.2.3.4')).toBe('candidate:public-consultant-detail:1.2.3.4')
    expect(candidatePublicConsultantListRateLimitKey('1.2.3.4')).toBe('candidate:public-consultant-list:1.2.3.4')
  })

  it('caps public consultant detail at 60/hour/ip and lists at 120/hour/ip', () => {
    expect(CANDIDATE_PUBLIC_CONSULTANT_DETAIL_LIMIT_PER_HOUR).toBe(120)
    expect(CANDIDATE_PUBLIC_CONSULTANT_LIST_LIMIT_PER_HOUR).toBe(600)
    expect(CANDIDATE_PUBLIC_CONSULTANT_DETAIL_WINDOW_MS).toBe(RATE_WINDOW.hour)
    expect(CANDIDATE_PUBLIC_CONSULTANT_LIST_WINDOW_MS).toBe(RATE_WINDOW.hour)
  })
})

