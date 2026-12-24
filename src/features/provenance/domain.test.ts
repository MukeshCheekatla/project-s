import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'

import {
  GENESIS_HASH,
  canonicalize,
  chainBundleRootHash,
  hashEvent,
  makeEvent,
  replay,
  verifyChain,
  type ChainEvent,
} from './domain'

const base = {
  id: 'e1',
  actorId: 'bsr-1',
  subjectType: 'consultant',
  subjectId: 'c-1',
  eventType: 'consent.recorded',
  payload: { client: 'Acme', rateUsd: 120 },
  occurredAt: '2026-11-30T10:00:00.000Z',
  idempotencyKey: 'key-1',
}

describe('canonicalize', () => {
  it('is stable when object key order changes', () => {
    expect(canonicalize({ b: 2, a: { d: 4, c: 3 } })).toBe(canonicalize({ a: { c: 3, d: 4 }, b: 2 }))
  })
})

describe('hashEvent', () => {
  it('implements sha256(prevHash + canonicalize(payload) + occurredAt + actorId)', () => {
    const expected = createHash('sha256')
      .update(GENESIS_HASH + canonicalize(base.payload) + base.occurredAt + base.actorId)
      .digest('hex')
    expect(hashEvent(GENESIS_HASH, base.payload, base.occurredAt, base.actorId)).toBe(expected)
    expect(expected).toMatch(/^[a-f0-9]{64}$/)
    expect(GENESIS_HASH).toBe('0'.repeat(64))
  })

  it('changes when the payload, occurredAt, actorId or previous hash changes', () => {
    const original = hashEvent(GENESIS_HASH, base.payload, base.occurredAt, base.actorId)
    expect(hashEvent(GENESIS_HASH, { client: 'Acme', rateUsd: 121 }, base.occurredAt, base.actorId)).not.toBe(original)
    expect(hashEvent(GENESIS_HASH, base.payload, '2026-11-30T10:05:00.000Z', base.actorId)).not.toBe(original)
    expect(hashEvent(GENESIS_HASH, base.payload, base.occurredAt, 'bsr-2')).not.toBe(original)
    expect(hashEvent('deadbeef', base.payload, base.occurredAt, base.actorId)).not.toBe(original)
  })
})

function makeChain(): ChainEvent[] {
  const first = makeEvent(base)
  const second = makeEvent({
    ...base,
    id: 'e2',
    eventType: 'submission.created',
    payload: { client: 'Acme', rateUsd: 120, recipient: 'Prime V' },
    occurredAt: '2026-11-30T10:05:00.000Z',
    idempotencyKey: 'key-2',
  }, first.hash)
  return [first, second]
}

describe('makeEvent', () => {
  it('uses the all-zero genesis hash when no previous hash is given', () => {
    const event = makeEvent(base)
    expect(event.prevHash).toBe(GENESIS_HASH)
    expect(event.hash).toBe(hashEvent(GENESIS_HASH, base.payload, base.occurredAt, base.actorId))
    expect(event.id).toBe('e1')
  })
})

describe('verifyChain', () => {
  it('accepts a well-formed chain', () => {
    expect(verifyChain(makeChain())).toBe(true)
  })

  it('accepts an empty chain', () => {
    expect(verifyChain([])).toBe(true)
  })

  it('rejects a tampered payload', () => {
    const chain = makeChain()
    chain[0] = { ...chain[0], payload: { client: 'Other' } }
    expect(verifyChain(chain)).toBe(false)
  })

  it('rejects a tampered occurredAt or actorId', () => {
    const chain = makeChain()
    expect(verifyChain([{ ...chain[0], occurredAt: '2026-11-30T11:00:00.000Z' }, chain[1]])).toBe(false)
    expect(verifyChain([{ ...chain[0], actorId: 'bsr-2' }, chain[1]])).toBe(false)
  })

  it('rejects a broken previous-hash link', () => {
    const chain = makeChain()
    chain[1] = { ...chain[1], prevHash: 'broken' }
    expect(verifyChain(chain)).toBe(false)
  })

  it('rejects a chain that does not start at genesis', () => {
    const chain = makeChain()
    chain[0] = { ...chain[0], prevHash: 'not-genesis' }
    expect(verifyChain(chain)).toBe(false)
  })

  it('rejects a tampered event hash', () => {
    const chain = makeChain()
    chain[1] = { ...chain[1], hash: 'f'.repeat(64) }
    expect(verifyChain(chain)).toBe(false)
  })

  it('rejects duplicate event ids', () => {
    const chain = makeChain()
    chain[1] = { ...chain[1], id: 'e1' }
    expect(verifyChain(chain)).toBe(false)
  })

  it('rejects events recorded out of time order', () => {
    const first = makeEvent(base)
    const earlier = makeEvent(
      { ...base, id: 'e2', occurredAt: '2026-11-30T09:00:00.000Z', idempotencyKey: 'key-2' },
      first.hash,
    )
    expect(verifyChain([first, earlier])).toBe(false)
  })
})

describe('replay', () => {
  it('returns only the selected subject in occurredAt order', () => {
    const chain = makeChain()
    const other = makeEvent({ ...base, id: 'e3', subjectId: 'c-2' }, chain[1].hash)
    expect(replay([...chain, other], 'c-1').map((e) => e.id)).toEqual(['e1', 'e2'])
  })

  it('filters by subjectType as well when asked', () => {
    const chain = makeChain()
    const other = makeEvent({ ...base, id: 'e3', subjectId: 'r-1', subjectType: 'requirement' }, chain[1].hash)
    expect(replay([...chain, other], 'c-1', 'consultant').map((e) => e.id)).toEqual(['e1', 'e2'])
    expect(replay([...chain, other], 'c-1', 'requirement')).toEqual([])
  })
})

describe('chainBundleRootHash', () => {
  it('is deterministic and changes when any event changes', () => {
    const chain = makeChain()
    const root = chainBundleRootHash(chain)
    expect(root).toMatch(/^[a-f0-9]{64}$/)
    expect(chainBundleRootHash(chain)).toBe(root)
    expect(chainBundleRootHash([chain[0], { ...chain[1], payload: { x: 1 } }])).not.toBe(root)
  })
})
