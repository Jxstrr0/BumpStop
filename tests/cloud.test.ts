// Cloud backup (src/persist/cloud.ts): the copy holds all three slots, each
// read back through decodeSaveCode; the cloud code stays on this phone.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { encodeSaveCode } from '../src/persist/code'
import { cleanCloudCode, Cloud, CloudHeld, fingerprint, newCloudCode, readCloudState, showCloudCode } from '../src/persist/cloud'
import { contractRaid, driveAuto, newCareer, offers, settle, takeContract } from '../src/sim/career'
import { joinGarages, readGarages } from '../src/persist/cloudCopy'
import { newSave, readSave, type GarageSave } from '../src/persist/save'

const later = () => ({ ...newSave(), year: newSave().year + 3 })

describe('the cloud copy', () => {
  it('round trips three slots, empty ones too', async () => {
    const copy = await joinGarages([later(), null, newSave()])
    expect(copy.split('$')).toHaveLength(3)
    expect(copy).toMatch(/^BMP1:[A-Za-z0-9+/=_.:$-]+$/)
    expect(await readGarages(copy)).toEqual([later(), null, newSave()])
  })

  it('starts with BMP1: even when slot 1 is empty, so the Worker takes it', async () => {
    expect((await joinGarages([null, later(), null])).startsWith('BMP1:0$BMP1:')).toBe(true)
  })

  it('refuses the wrong number of slots, all empty, or a changed code', async () => {
    const one = await encodeSaveCode(later())
    await expect(readGarages(one)).rejects.toThrow()
    await expect(readGarages(`${one}$${one}$${one}$${one}`)).rejects.toThrow()
    await expect(readGarages('BMP1:0$BMP1:0$BMP1:0')).rejects.toThrow()
    await expect(readGarages(`${one.slice(0, -1)}x$BMP1:0$BMP1:0`)).rejects.toThrow()
  })
})

describe('the cloud code', () => {
  it('is 16 easy-to-read letters and numbers', () => {
    for (let i = 0; i < 50; i++) expect(newCloudCode()).toMatch(/^[2-9A-HJKMNP-Z]{16}$/)
    expect(showCloudCode('K7QF2MXP9WCDHT4R')).toBe('K7QF-2MXP-9WCD-HT4R')
    expect(cleanCloudCode('k7qf-2mxp 9wcd-ht4r')).toBe('K7QF2MXP9WCDHT4R')
    expect(cleanCloudCode('K7QF2MXP9WCDHT4O')).toBeNull()
    // An object with a bent toString used to throw and stop the game at launch (red-team round, 9 Dec 2026).
    expect(cleanCloudCode({ toString: 1 })).toBeNull()
    expect(readCloudState(JSON.stringify({ on: true, code: { toString: 1 } })).code).toBeNull()
  })

  it('reads this phone’s settings safely', () => {
    const off = { code: null, on: false, last: 0, fp: '' }
    expect(readCloudState(null)).toEqual(off)
    expect(readCloudState('[]')).toEqual(off)
    expect(readCloudState('{"code":"<b>","on":"yes","last":-1}')).toEqual(off)
    expect(readCloudState('{"code":"K7QF2MXP9WCDHT4R","on":true,"last":7,"fp":"ab"}')).toEqual({ code: 'K7QF2MXP9WCDHT4R', on: true, last: 7, fp: 'ab' })
  })

  it('a fingerprint spots a change', () => {
    expect(fingerprint('a')).not.toBe(fingerprint('b'))
    expect(fingerprint('a')).toMatch(/^[0-9a-f]{32}$/)
  })
})

describe('a slot this phone can’t read', () => {
  it('holds the copy back and says so, then sends again once it reads', async () => {
    const sent = vi.fn(async () => new Response('{}', { status: 200 }))
    vi.stubGlobal('fetch', sent)
    let damaged = true
    const cloud = new Cloud({
      url: 'http://localhost/v1/bumpstop/',
      key: 'bumpstop.cloud',
      backup: async () => {
        if (damaged) throw new CloudHeld()
        return joinGarages([later(), null, null])
      },
    })
    let told = 0
    cloud.onChange = () => told++
    cloud.state.on = true
    cloud.now()
    await vi.waitFor(() => expect(cloud.error).toBe('held'))
    expect(sent).not.toHaveBeenCalled()
    expect(told).toBeGreaterThan(0)
    expect(cloud.info()).toContain('can\'t be read')
    damaged = false
    cloud.now()
    await vi.waitFor(() => expect(sent).toHaveBeenLastCalledWith(expect.anything(), expect.objectContaining({ method: 'PUT' })))
    await vi.waitFor(() => expect(cloud.error).toBe(''))
    vi.unstubAllGlobals()
  })
})

// Two phones on one cloud code (26 December 2026): a send looks first.

const CODE = 'K7QF2MXP9WCDHT4R'

/** A pretend localStorage, the pretend service behind fetch, and what it was asked. */
function world() {
  const kept = new Map<string, string>()
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => kept.get(k) ?? null,
    setItem: (k: string, v: string) => void kept.set(k, v),
  })
  const w = { copy: null as string | null, asked: [] as string[], down: false, loseAnswer: false }
  vi.stubGlobal('fetch', async (_url: string, o: RequestInit = {}) => {
    w.asked.push(o.method ?? 'GET')
    if (w.down) throw new Error('no service')
    if (o.method !== 'PUT') return w.copy ? new Response(w.copy) : new Response('{}', { status: 404 })
    w.copy = String(o.body)
    if (w.loseAnswer) throw new Error('the answer got lost')
    return new Response('{}')
  })
  return w
}

/** A phone (or, with the same key, a second tab on it): its garage, its cloud and a way to put it away. */
function phone(key: string, stored: object = { code: CODE, on: true }) {
  if (localStorage.getItem(key) === null) localStorage.setItem(key, JSON.stringify(stored))
  const window = new EventTarget()
  const document = Object.assign(new EventTarget(), { hidden: false })
  vi.stubGlobal('window', window)
  vi.stubGlobal('document', document)
  const slot: { save: GarageSave } = { save: newSave() }
  const cloud = new Cloud({ url: 'http://localhost/v1/bumpstop/', key, wait: 1, backup: () => joinGarages([slot.save, null, null]) })
  const p = {
    slot,
    cloud,
    /** A change to the garage, then the quiet time passing. */
    async play(years: number) {
      slot.save = { ...newSave(), year: newSave().year + years }
      cloud.soon()
      await cloud.send(false)
    },
    away() {
      document.hidden = true
      document.dispatchEvent(new Event('visibilitychange'))
      window.dispatchEvent(new Event('pagehide'))
    },
    back() {
      document.hidden = false
      document.dispatchEvent(new Event('visibilitychange'))
    },
  }
  return p
}

const upThere = async (copy: string | null) => (await readGarages(JSON.parse(copy!).code))[0]!.year - newSave().year
const settleDown = () => new Promise((r) => setTimeout(r, 150))

describe('two phones on one cloud code', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('the phone that is behind sends nothing over the newer copy, and asks', async () => {
    const w = world()
    const old = phone('old')
    await old.play(1)
    const fresh = phone('new')
    fresh.cloud.adopt(CODE, Date.now(), await readGarages(JSON.parse(w.copy!).code))
    await fresh.play(5)
    w.asked.length = 0
    await old.play(2)
    expect(w.asked).toEqual(['GET'])
    expect(old.cloud.error).toBe('newer')
    expect(old.cloud.there?.saves?.[0]?.year).toBe(newSave().year + 5)
    expect(old.cloud.status()).toBe('Paused')
    // Playing on, Back up now and putting it away send nothing either.
    await old.play(3)
    old.cloud.now()
    old.away()
    await settleDown()
    expect(w.asked).toEqual(['GET'])
    // Off and On looks again, and stays paused.
    old.cloud.setOn(false)
    old.cloud.setOn(true)
    await vi.waitFor(() => expect(old.cloud.error).toBe('newer'))
    expect(await upThere(w.copy)).toBe(5)
    // "Keep this one" is the only way over it.
    old.cloud.keep()
    await vi.waitFor(async () => expect(await upThere(w.copy)).toBe(3))
    await vi.waitFor(() => expect(old.cloud.error).toBe(''))
    await fresh.play(6)
    expect(fresh.cloud.error).toBe('newer')
    expect(await upThere(w.copy)).toBe(3)
  })

  it('only opening the game sends nothing: the same garages in another field order are the same game', async () => {
    const w = world()
    const old = phone('old')
    const career = newCareer(5)
    takeContract(career, offers(career)[0]!)
    const raid = contractRaid(career)
    driveAuto(raid)
    settle(career, raid)
    const live = { ...newSave(), career }
    old.slot.save = live
    old.cloud.soon()
    await old.cloud.send(false)
    const reloaded = readSave(JSON.parse(JSON.stringify(live)))
    expect(await joinGarages([reloaded, null, null])).not.toBe(JSON.parse(w.copy!).code)
    w.copy = JSON.stringify({ savedAt: 1, code: await joinGarages([later(), null, null]) }) // another phone has played on
    w.asked.length = 0
    old.slot.save = reloaded
    old.cloud.soon()
    await old.cloud.send(false)
    expect(w.asked).toEqual([])
    expect(old.cloud.error).toBe('')
  }, 60_000) // it drives a whole raid

  it('an update asks nobody for nothing: a fingerprint of the text still counts', async () => {
    const w = world()
    const code = await joinGarages([later(), null, null])
    w.copy = JSON.stringify({ savedAt: 1, code })
    const p = phone('old', { code: CODE, on: true, last: 1, fp: fingerprint(code) })
    p.slot.save = later()
    p.cloud.soon()
    await p.cloud.send(false)
    expect(w.asked).toEqual(['GET']) // the same game is up there already
    expect(p.cloud.error).toBe('')
    const q = phone('other', { code: CODE, on: true, last: 1, fp: fingerprint(code) })
    await q.play(7)
    expect(w.asked).toEqual(['GET', 'GET', 'PUT'])
    expect(q.cloud.error).toBe('')
  })

  it('two tabs on one phone don\u2019t pause each other', async () => {
    const w = world()
    const one = phone('same')
    await one.play(1)
    const two = phone('same')
    await two.play(2)
    await one.play(3)
    await two.play(4)
    expect([one.cloud.error, two.cloud.error]).toEqual(['', ''])
    expect(await upThere(w.copy)).toBe(4)
  })

  it('a closing page sends one copy, and only after a fresh look', async () => {
    const w = world()
    const p = phone('old')
    const change = (years: number) => {
      p.slot.save = { ...newSave(), year: newSave().year + years }
      p.cloud.soon()
    }
    p.cloud.state.on = true
    await p.play(1)
    change(2)
    w.asked.length = 0
    p.away()
    await vi.waitFor(async () => expect(await upThere(w.copy)).toBe(2))
    await settleDown()
    expect(w.asked).toEqual(['PUT']) // hide and leave both fire: one copy
    // Back again, the last look is old news.
    p.back()
    change(3)
    w.asked.length = 0
    p.away()
    await settleDown()
    expect(w.asked).not.toContain('PUT')
    // A look that fails leaves nothing to trust.
    p.back()
    await p.play(4)
    w.down = true
    await p.play(5)
    expect(p.cloud.error).toBe('failed')
    w.down = false
    w.asked.length = 0
    p.away()
    await settleDown()
    expect(w.asked).toEqual([])
  })

  it('a send whose answer got lost doesn’t look like another phone', async () => {
    const w = world()
    const p = phone('old')
    await p.play(1)
    w.loseAnswer = true
    await p.play(2)
    w.loseAnswer = false
    await p.play(3)
    expect(p.cloud.error).toBe('')
    expect(await upThere(w.copy)).toBe(3)
  })

  it('looks at the cloud no more than once in half a minute', async () => {
    const w = world()
    const p = phone('old')
    await p.play(1)
    w.asked.length = 0
    p.slot.save = later()
    p.cloud.soon()
    await settleDown()
    expect(w.asked).toEqual([])
  })

  it('leaves a copy it can’t read alone', async () => {
    const w = world()
    w.copy = JSON.stringify({ savedAt: 1, code: 'BMP1:from-a-newer-game' })
    const p = phone('old')
    await p.play(1)
    expect(w.asked).toEqual(['GET'])
    expect(p.cloud.error).toBe('newer')
    expect(p.cloud.there?.saves).toBeNull()
  })

  it('a slot the storage didn’t open says reload, not delete', async () => {
    world()
    const cloud = new Cloud({
      url: 'http://localhost/v1/bumpstop/',
      key: 'held',
      backup: async () => {
        throw new CloudHeld(true)
      },
    })
    cloud.state.on = true
    cloud.now()
    await vi.waitFor(() => expect(cloud.error).toBe('unread'))
    expect(cloud.info()).toContain('Reload')
    expect(cloud.info()).not.toContain('Delet')
  })
})
