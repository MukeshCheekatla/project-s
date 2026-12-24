export type WorkMode = 'onsite' | 'remote' | 'hybrid'

export const US_STATES: ReadonlyArray<readonly [code: string, name: string]> = [
  ['AL', 'Alabama'], ['AK', 'Alaska'], ['AZ', 'Arizona'], ['AR', 'Arkansas'],
  ['CA', 'California'], ['CO', 'Colorado'], ['CT', 'Connecticut'], ['DE', 'Delaware'],
  ['DC', 'District of Columbia'], ['FL', 'Florida'], ['GA', 'Georgia'], ['HI', 'Hawaii'],
  ['ID', 'Idaho'], ['IL', 'Illinois'], ['IN', 'Indiana'], ['IA', 'Iowa'], ['KS', 'Kansas'],
  ['KY', 'Kentucky'], ['LA', 'Louisiana'], ['ME', 'Maine'], ['MD', 'Maryland'],
  ['MA', 'Massachusetts'], ['MI', 'Michigan'], ['MN', 'Minnesota'], ['MS', 'Mississippi'],
  ['MO', 'Missouri'], ['MT', 'Montana'], ['NE', 'Nebraska'], ['NV', 'Nevada'],
  ['NH', 'New Hampshire'], ['NJ', 'New Jersey'], ['NM', 'New Mexico'], ['NY', 'New York'],
  ['NC', 'North Carolina'], ['ND', 'North Dakota'], ['OH', 'Ohio'], ['OK', 'Oklahoma'],
  ['OR', 'Oregon'], ['PA', 'Pennsylvania'], ['RI', 'Rhode Island'], ['SC', 'South Carolina'],
  ['SD', 'South Dakota'], ['TN', 'Tennessee'], ['TX', 'Texas'], ['UT', 'Utah'],
  ['VT', 'Vermont'], ['VA', 'Virginia'], ['WA', 'Washington'], ['WV', 'West Virginia'],
  ['WI', 'Wisconsin'], ['WY', 'Wyoming'],
]

const ALIASES = new Map<string, string>()
for (const [code, name] of US_STATES) {
  ALIASES.set(code.toLowerCase(), name.toLowerCase())
  ALIASES.set(name.toLowerCase(), name.toLowerCase())
}

/** Expand state codes and names to one canonical value for comparisons. */
export function canonicalState(token: string): string {
  return ALIASES.get(token.toLowerCase()) ?? ''
}

/** Reverse lookup used for compact city labels. */
export function stateCode(state: string): string {
  const key = state.toLowerCase()
  return US_STATES.find(([code, name]) => code.toLowerCase() === key || name.toLowerCase() === key)?.[0] ?? state.toUpperCase()
}

/** Split "Alpharetta, GA" into city and state canonical values. */
export function parseLocation(location: string | null | undefined): { city: string; state: string } {
  const parts = (location ?? '').split(',').map((part) => part.trim()).filter(Boolean)
  if (parts.length === 0) return { city: '', state: '' }
  const last = parts[parts.length - 1]
  const isState = last.length <= 2 || ALIASES.has(last.toLowerCase())
  return {
    city: (isState ? parts.slice(0, -1).join(' ') : location ?? '').trim(),
    state: isState ? stateCode(last) : '',
  }
}
