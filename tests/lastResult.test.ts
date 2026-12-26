// The results card outlives a reload, for the career it belongs to and only until the player taps on.
import { describe, expect, it } from 'vitest'
import { newCareer, settle } from '../src/sim/career'
import { dropResult, keepResult, readResult } from '../src/ui/lastResult'

function memory(): Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> {
  const m = new Map<string, string>()
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: (k) => void m.delete(k) }
}

describe('the last results card', () => {
  it('comes back after a reload with the same words', () => {
    const store = memory()
    const c = newCareer(7)
    const settlement = settle(c, null)
    keepResult(1, c, { settlement, table: null }, store)
    expect(readResult(1, structuredClone(c), store)?.settlement).toEqual(settlement)
    dropResult(store)
    expect(readResult(1, c, store)).toBeNull()
  })

  it('is not shown to another slot, another career or another raid', () => {
    const store = memory()
    const c = newCareer(7)
    const early = structuredClone(c)
    const settlement = settle(c, null)
    keepResult(1, c, { settlement, table: null }, store)
    expect(readResult(2, c, store)).toBeNull()
    expect(readResult(1, early, store)).toBeNull()
    expect(readResult(1, { ...c, seed: 8 }, store)).toBeNull()
  })

  it('odd storage reads as nothing kept', () => {
    const store = memory()
    for (const bad of ['{', '5', '{"of":"1:7:0:0"}']) {
      store.setItem('bumpstop.result', bad)
      expect(readResult(1, newCareer(7), store)).toBeNull()
    }
  })
})
