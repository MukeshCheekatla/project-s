import { AVAILABILITY_VALUES } from '@/contracts/availability'
import type { BenchField } from '../../db/schema'

export type { BenchField }

export type BenchRecord = {
  id: string
  name: string
  fields: BenchField[]
  position: number
}

export const TEMPLATE_FIELDS: BenchField[] = [
  { key: 'fullName', label: 'Name', type: 'text', options: [], hidden: false },
  { key: 'title', label: 'Role', type: 'text', options: [], hidden: false },
  {
    key: 'workAuthorization',
    label: 'Visa',
    type: 'dropdown',
    options: ['H1B', 'H1B (T)', 'GC', 'GC-EAD', 'USC', 'OPT', 'CPT', 'EAD', 'H4EAD'],
    hidden: false,
  },
  { key: 'experienceYears', label: 'Experience', type: 'number', options: [], hidden: false },
  { key: 'location', label: 'Location', type: 'text', options: [], hidden: false },
  {
    key: 'workMode',
    label: 'Onsite/Remote',
    type: 'dropdown',
    options: ['onsite', 'remote', 'hybrid'],
    hidden: false,
  },
  { key: 'companyName', label: 'Company name', type: 'text', options: [], hidden: false },
  { key: 'rateUsd', label: 'Rate', type: 'number', options: [], hidden: false },
  {
    key: 'availability',
    label: 'Status',
    type: 'dropdown',
    options: [...AVAILABILITY_VALUES],
    hidden: false,
  },
  { key: 'skills', label: 'Skills', type: 'text', options: [], hidden: false },
]
