import type { BenchField } from '@/features/bench'
import type { CandidateInput } from './service'

export type CandidateRow = {
  id: string
  fullName: string
  title: string
  skills: string[]
  location: string | null
  workAuthorization: string | null
  experienceYears: number | null
  rateUsd: number | null
  workMode: string | null
  companyName: string | null
  availability: string
  notes: string | null
  customFields: Record<string, string>
  assignedToId?: string | null
  assigneeName?: string | null
  linkedinUrl?: string | null
  email?: string | null
  phone?: string | null
}

const canonical = new Set([
  'fullName',
  'title',
  'skills',
  'location',
  'workAuthorization',
  'experienceYears',
  'workMode',
  'companyName',
  'rateUsd',
  'availability',
  'notes',
  'linkedinUrl',
  'email',
  'phone',
])

export function readField(row: CandidateRow, key: string): string {
  switch (key) {
    case 'fullName':
      return row.fullName ?? ''
    case 'title':
      return row.title ?? ''
    case 'skills':
      return (row.skills ?? []).join(', ')
    case 'location':
      return row.location ?? ''
    case 'workAuthorization':
      return row.workAuthorization ?? ''
    case 'workMode':
      return row.workMode ?? ''
    case 'companyName':
      return row.companyName ?? ''
    case 'experienceYears':
      return row.experienceYears === null ? '' : String(row.experienceYears)
    case 'rateUsd':
      return row.rateUsd === null ? '' : String(row.rateUsd)
    case 'availability':
      return row.availability ?? ''
    case 'notes':
      return row.notes ?? ''
    case 'linkedinUrl':
      return row.linkedinUrl ?? ''
    case 'email':
      return row.email ?? ''
    case 'phone':
      return row.phone ?? ''
    default:
      return row.customFields?.[key] ?? ''
  }
}

export function buildPatch(
  key: string,
  value: string,
  _field: BenchField,
): Partial<CandidateInput> {
  if (!canonical.has(key)) {
    return { customFields: { [key]: value } }
  }

  switch (key) {
    case 'skills':
      return {
        skills: value
          .split(',')
          .map((item) => item.trim())
          .filter(Boolean),
      }
    case 'experienceYears': {
      const parsed = Number.parseInt(value, 10)
      return { experienceYears: Number.isFinite(parsed) ? parsed : undefined }
    }
    case 'rateUsd': {
      const parsed = Number.parseInt(value.replace(/[^0-9]/g, ''), 10)
      return { rateUsd: Number.isFinite(parsed) ? parsed : undefined }
    }
    case 'availability':
      return { availability: value as CandidateInput['availability'] }
    case 'workMode':
      return { workMode: value as CandidateInput['workMode'] }
    case 'location':
    case 'workAuthorization':
    case 'companyName':
    case 'linkedinUrl':
    case 'email':
    case 'phone':
    case 'notes':
      return { [key]: value }
    default:
      return { [key]: value }
  }
}

