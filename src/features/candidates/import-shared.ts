export const CANONICAL_FIELDS = [
  'fullName',
  'title',
  'skills',
  'workAuthorization',
  'experienceYears',
  'location',
  'workMode',
  'companyName',
  'rateUsd',
  'availability',
  'notes',
  'linkedinUrl',
  'email',
  'phone',
] as const

export type ColumnMapping = Record<string, string>

export const SKIP_FIELD = '__skip__'
export const CUSTOM_FIELD = '__custom__'

function cleanCell(value: unknown): string {
  return String(value ?? '').replace(/^\uFEFF/, '').trim()
}

export function signatureOf(headers: string[]): string {
  return headers
    .map((header) => cleanCell(header).toLowerCase().replace(/\s+/g, ' '))
    .filter(Boolean)
    .sort()
    .join('|')
}

function looksNumeric(value: string): boolean {
  const stripped = value.replace(/\s|\/hr|\$|>|<|\./gi, '')
  return /\d/.test(stripped) && !/[a-zA-Z]/.test(stripped)
}

export function suggestMapping(headers: string[], rows: string[][]): ColumnMapping {
  const mapping: ColumnMapping = {}
  for (const [index, header] of headers.entries()) {
    const key = header.toLowerCase().trim()
    const sample = rows.slice(0, 25).map((row) => row[index] ?? '')
    const mostlyNumeric = sample.filter(Boolean).length > 0 && sample.filter(Boolean).every(looksNumeric)

    // Private identity columns first: "Company Email" / "Email Address" /
    // "Contact Number" must never fall through to company/name/numeric rules.
    if (/linkedin/.test(key)) {
      mapping[header] = 'linkedinUrl'
    } else if (/e-?mail/.test(key)) {
      mapping[header] = 'email'
    } else if (/(phone|mobile|telephone|whatsapp|contact\s*(no|number)|\bcell\b)/.test(key)) {
      mapping[header] = 'phone'
    } else if (/^(name|full\s*name|consultant|resource|consultant\s*name|candidate|candidate\s*name)$/.test(key)) {
      mapping[header] = 'fullName'
    } else if (/(skill|technolog|stack|primary\s+skill)/.test(key)) {
      mapping[header] = 'skills'
    } else if (/(role|title|position|designation)/.test(key) && !/visa/.test(key)) {
      mapping[header] = 'title'
    } else if (/(visa|work\s*auth|authorization|status\s*of\s*visa)/.test(key)) {
      mapping[header] = 'workAuthorization'
    } else if (/(experience|exp\b|exp\.|years)/.test(key)) {
      mapping[header] = 'experienceYears'
    } else if (/(availability|^status$|^bench\s*status$)/.test(key)) {
      mapping[header] = 'availability'
    } else if (/(onsite|on-site|remote|work\s*mode|workplace|work\s*setting)/.test(key)) {
      // "Onsite/Remote" is a work mode, not a second location column.
      mapping[header] = 'workMode'
    } else if (/(company|employer)/.test(key) && !/client/.test(key)) {
      mapping[header] = 'companyName'
    } else if (/(location|city|state)/.test(key) && !/relocat/.test(key)) {
      mapping[header] = 'location'
    } else if (/(rate|pay|cost|price|bill)/.test(key)) {
      // Never infer rate from numeric-ness alone: SNo/experience columns are
      // numeric too and would leak in as $1, $2, $3... rates.
      mapping[header] = 'rateUsd'
    } else if (mostlyNumeric) {
      mapping[header] = CUSTOM_FIELD
    } else if (/(notes?|comments?|remarks?|feedback)/.test(key)) {
      mapping[header] = 'notes'
    } else {
      mapping[header] = CUSTOM_FIELD
    }
  }
  return mapping
}
