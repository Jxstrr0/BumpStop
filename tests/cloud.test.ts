// Cloud backup (src/persist/cloud.ts): the copy holds all three slots, each
// read back through decodeSaveCode; the cloud code stays on this phone.
import { describe, expect, it, vi } from 'vitest'
import { encodeSaveCode } from '../src/persist/code'
import { cleanCloudCode, Cloud, CloudHeld, fingerprint, newCloudCode, readCloudState, showCloudCode } from '../src/persist/cloud'
import { joinGarages, readGarages } from '../src/persist/cloudCopy'
import { newSave } from '../src/persist/save'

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
    await vi.waitFor(() => expect(sent).toHaveBeenCalledTimes(1))
    await vi.waitFor(() => expect(cloud.error).toBe(''))
    vi.unstubAllGlobals()
  })
})
