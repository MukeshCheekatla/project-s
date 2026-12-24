import { describe, expect, it } from 'vitest'

import { bundleChecksum, canonicalizeBundle, parseBundle, type ProvenanceBundle } from './bundle'

const record = {
  identityKey: 'email:ada@example.com',
  clientName: 'Acme',
  requirementKey: 'senior-java',
  rateUsd: 90,
  scope: 'submission' as const,
  validFrom: '2026-11-01T00:00:00.000Z',
  validUntil: null,
  revokedAt: null,
  rtrNote: 'RTR on file',
  createdAt: '2026-11-02T00:00:00.000Z',
}

const bundle: ProvenanceBundle = {
  version: 1,
  sourceLabel: 'Acme Bench',
  exportedAt: '2026-11-30T00:00:00.000Z',
  records: [record],
}

describe('provenance bundle', () => {
  it('canonicalizes independent of key and record order', () => {
    const reordered: ProvenanceBundle = {
      exportedAt: bundle.exportedAt,
      sourceLabel: bundle.sourceLabel,
      version: 1,
      records: [{ ...record, createdAt: '2026-11-03T00:00:00.000Z' }, { ...record, clientName: 'Zeta' }],
    }
    const swapped: ProvenanceBundle = {
      ...reordered,
      records: [...reordered.records].reverse(),
    }
    expect(canonicalizeBundle(reordered)).toBe(canonicalizeBundle(swapped))
  })

  it('produces a stable checksum that changes with the content', async () => {
    const first = await bundleChecksum(bundle)
    expect(first).toBe(await bundleChecksum(bundle))
    expect(first).not.toBe(await bundleChecksum({ ...bundle, sourceLabel: 'Other' }))
  })

  it('validates the wire format', () => {
    expect(parseBundle(JSON.parse(JSON.stringify(bundle)))).toEqual(bundle)
    expect(() => parseBundle({ ...bundle, version: 2 })).toThrow()
    expect(() => parseBundle({ ...bundle, records: [{ ...record, scope: 'unknown' }] })).toThrow()
  })
})
