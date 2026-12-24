import { describe, expect, it } from 'vitest'

import { AVAILABILITY_VALUES } from '@/contracts/availability'

import { TEMPLATE_FIELDS } from './index'

describe('bench field contract', () => {
  it('ships unique column keys', () => {
    const keys = TEMPLATE_FIELDS.map((field) => field.key)
    expect(new Set(keys).size).toBe(keys.length)
  })

  it('derives status options from the shared availability contract', () => {
    const status = TEMPLATE_FIELDS.find((field) => field.key === 'availability')
    expect(status?.options).toEqual([...AVAILABILITY_VALUES])
  })
})
