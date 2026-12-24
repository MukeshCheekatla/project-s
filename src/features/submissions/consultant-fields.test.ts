import { describe, expect, it } from 'vitest'

import { benchProfileFieldsIn } from './consultant-fields'

describe('benchProfileFieldsIn', () => {
  it('finds profile columns in a sheet patch', () => {
    expect(benchProfileFieldsIn({ candidateName: 'x', feedback: 'ok', chain: 'direct_client' })).toEqual(['candidateName'])
  })

  it('ignores submission-owned columns', () => {
    expect(benchProfileFieldsIn({ feedback: 'ok', clientName: 'Acme' })).toEqual([])
  })
})
