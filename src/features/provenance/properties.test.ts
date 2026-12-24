import { describe, expect, it } from 'vitest'

import {
  canonicalize,
  chainBundleRootHash,
  makeEvent,
  replay,
  verifyChain,
  type ChainEventRecord,
} from './domain'

/** Small deterministic PRNG so a failure reproduces from its seed. */
function random(seed: number) {
  let state = seed >>> 0
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0
    return state / 0xffffffff
  }
}

function buildChain(seed: number, length: number): ChainEventRecord[] {
  const next = random(seed)
  const events: ChainEventRecord[] = []
  let prevHash = '0'.repeat(64)
  let time = Date.UTC(2026, 0, 1)

  for (let index = 0; index < length; index += 1) {
    time += Math.floor(next() * 60_000) + 1
    const payload = {
      client: ['Acme', 'Globex', 'Initech'][Math.floor(next() * 3)],
      rateUsd: Math.floor(next() * 200),
      tags: [Math.floor(next() * 5), Math.floor(next() * 5)],
      nested: { z: next(), a: { flag: next() > 0.5 } },
    }
    const base = {
      id: 'event-' + seed + '-' + index,
      teamId: 'team-' + seed,
      actorId: 'actor-' + Math.floor(next() * 4),
      subjectType: next() > 0.5 ? 'consultant' : 'requirement',
      subjectId: 'subject-' + Math.floor(next() * 3),
      eventType: 'property.recorded',
      payload,
      occurredAt: new Date(time).toISOString(),
      recordedAt: new Date(time).toISOString(),
      idempotencyKey: 'key-' + seed + '-' + index,
    }
    const event = makeEvent(base, prevHash)
    prevHash = event.hash
    events.push(event)
  }

  return events
}

describe('hash chain properties', () => {
  it('accepts every well-formed chain and rejects any single-field tamper', () => {
    for (let seed = 1; seed <= 25; seed += 1) {
      const chain = buildChain(seed, 12)
      expect(verifyChain(chain), 'seed ' + seed).toBe(true)

      for (let index = 0; index < chain.length; index += 1) {
        const tamperedPayload = chain.map((event, position) =>
          position === index
            ? { ...event, payload: { ...event.payload, rateUsd: Number(event.payload.rateUsd) + 1 } }
            : event,
        )
        expect(verifyChain(tamperedPayload), `payload ${seed}/${index}`).toBe(false)

        const tamperedActor = chain.map((event, position) =>
          position === index ? { ...event, actorId: event.actorId + 'x' } : event,
        )
        expect(verifyChain(tamperedActor), `actor ${seed}/${index}`).toBe(false)

        const tamperedHash = chain.map((event, position) =>
          position === index ? { ...event, hash: 'f'.repeat(64) } : event,
        )
        expect(verifyChain(tamperedHash), `hash ${seed}/${index}`).toBe(false)
      }
    }
  })

  it('rejects reordering and duplicate ids', () => {
    for (let seed = 1; seed <= 10; seed += 1) {
      const chain = buildChain(seed, 6)
      const swapped = [...chain]
      const first = swapped[0]
      swapped[0] = swapped[1]
      swapped[1] = first
      expect(verifyChain(swapped), 'order ' + seed).toBe(false)

      const duplicated = chain.map((event, index) =>
        index === 1 ? { ...event, id: chain[0].id } : event,
      )
      expect(verifyChain(duplicated), 'duplicate ' + seed).toBe(false)
    }
  })

  it('canonicalizes nested objects independently of key insertion order', () => {
    const next = random(99)
    for (let index = 0; index < 50; index += 1) {
      const b0 = next()
      const b1 = { d: next(), c: next() }
      const aF = next()
      const aE = next()
      const value = { b: [b0, b1], a: { f: aF, e: [aE] } }
      const reversed = { a: { e: [aE], f: aF }, b: [b0, { c: b1.c, d: b1.d }] }
      expect(canonicalize(value)).toBe(canonicalize(reversed))
    }
  })

  it('replay is stable, ordered and subject-scoped', () => {
    const events = buildChain(7, 20)
    for (const subjectId of new Set(events.map((event) => event.subjectId))) {
      const replayed = replay(events, subjectId)
      expect(replayed.every((event) => event.subjectId === subjectId)).toBe(true)
      const ordered = [...replayed].sort((a, b) => a.occurredAt.localeCompare(b.occurredAt))
      expect(replayed.map((event) => event.id)).toEqual(ordered.map((event) => event.id))
    }
  })

  it('the bundle root hash changes for any event change', () => {
    const events = buildChain(3, 10)
    const root = chainBundleRootHash(events)
    expect(chainBundleRootHash(events)).toBe(root)

    for (let index = 0; index < events.length; index += 1) {
      const changed = events.map((event, position) =>
        position === index ? { ...event, eventType: event.eventType + '.changed' } : event,
      )
      expect(chainBundleRootHash(changed)).not.toBe(root)
    }
  })
})
