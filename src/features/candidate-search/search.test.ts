import { describe, expect, it } from 'vitest'
import { DEFAULT_CANDIDATE_SEARCH, toConsultantSearch } from './search'

describe('toConsultantSearch', () => {
  it('preserves page, pageSize and sort instead of dropping them', () => {
    const mapped = toConsultantSearch({ ...DEFAULT_CANDIDATE_SEARCH, page: 3, pageSize: 10, sort: 'fullName.asc' })
    expect(mapped.page).toBe(3)
    expect(mapped.pageSize).toBe(10)
    expect(mapped.sort).toBe('fullName.asc')
    expect(mapped.limit).toBe(10)
    expect(mapped.offset).toBe(20)
  })

  it('keeps the default first page coherent', () => {
    const mapped = toConsultantSearch(DEFAULT_CANDIDATE_SEARCH)
    expect(mapped.offset).toBe(0)
    expect(mapped.limit).toBe(mapped.pageSize)
  })
})
