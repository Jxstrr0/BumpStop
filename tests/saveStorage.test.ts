/**
 * The save slots when the phone's database lets go (bug swarm, 26 December
 * 2026): a connection the browser closed is opened again, and a slot that
 * can't be fetched is never taken for an empty one.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { newSave } from '../src/persist/save'

/** Just enough of IndexedDB for the slots: a map of records behind a connection that can be closed. */
class FakeDatabase {
  records = new Map<number, unknown>()
  /** Every connection the game opened. */
  open: { closed: boolean; onclose: (() => void) | null }[] = []
  /** Reads and writes that fail before one works again. */
  failures = 0

  factory(): IDBFactory {
    const answer = (result: unknown, error?: Error) => {
      const req = { result, error, onsuccess: null as null | (() => void), onerror: null as null | (() => void) }
      queueMicrotask(() => (error ? req.onerror?.() : req.onsuccess?.()))
      return req
    }
    return {
      open: () => {
        const db = {
          closed: false,
          onclose: null,
          onversionchange: null,
          objectStoreNames: { contains: () => true },
          close() {
            this.closed = true
          },
          transaction: () => {
            if (db.closed) throw new DOMException('The database connection is closing.', 'InvalidStateError')
            const error = this.failures > 0 ? new Error('no answer') : undefined
            if (error) this.failures--
            const tx = { error, oncomplete: null as null | (() => void), onerror: null as null | (() => void), objectStore: () => ({
              get: (slot: number) => answer(this.records.get(slot), error),
              put: (rec: { slot: number }) => {
                if (!error) this.records.set(rec.slot, structuredClone(rec))
              },
              delete: (slot: number) => answer(this.records.delete(slot), error),
            }) }
            queueMicrotask(() => (error ? tx.onerror?.() : tx.oncomplete?.()))
            return tx
          },
        }
        this.open.push(db)
        return answer(db)
      },
    } as unknown as IDBFactory
  }
}

describe('the slots in the phone\'s database', () => {
  let fake: FakeDatabase
  let slots: typeof import('../src/persist/slots')
  beforeEach(async () => {
    fake = new FakeDatabase()
    vi.stubGlobal('indexedDB', fake.factory())
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    vi.resetModules()
    slots = await import('../src/persist/slots')
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('a save after the browser closed the connection opens it again', async () => {
    expect(await slots.writeSlot(1, newSave(), 1)).toBe(true)
    // Told about it…
    fake.open[0]!.closed = true
    fake.open[0]!.onclose?.()
    expect(await slots.writeSlot(1, newSave(), 2)).toBe(true)
    // …and not told.
    fake.open.at(-1)!.closed = true
    expect(await slots.writeSlot(1, newSave(), 3)).toBe(true)
    expect((await slots.listSlots())[0]).toMatchObject({ empty: false, damaged: false, savedAt: 3 })
  })

  it('one failed read is tried again', async () => {
    await slots.writeSlot(1, newSave(), 7)
    fake.failures = 1
    expect((await slots.listSlots())[0]).toMatchObject({ empty: false, damaged: false, savedAt: 7 })
  })

  it('a slot that can\'t be fetched is unread, not empty', async () => {
    await slots.writeSlot(1, newSave(), 7)
    fake.failures = 100
    const views = await slots.listSlots()
    expect(views.map((v) => [v.empty, v.damaged, v.unread])).toEqual([[false, true, true], [false, true, true], [false, true, true]])
    // And a write that fails says so.
    expect(await slots.writeSlot(1, newSave(), 8)).toBe(false)
  })
})
