// Offline play (plan PR 12): what the worker keeps, and that it only ever deletes this game's caches.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { CACHE_PREFIX, cacheName, isFullTruckModel, precacheList, staleCaches } from '../src/pwa/precache'

describe('offline cache', () => {
  it('names every cache with the bumpstop- prefix', () => {
    expect(CACHE_PREFIX).toBe('bumpstop-')
    expect(cacheName('0123456789abcdef')).toBe('bumpstop-0123456789')
  })

  it('keeps the game and the lite trucks, and leaves out the full trucks, the worker, CNAME, maps and old fonts', () => {
    const list = precacheList([
      'index.html',
      'sw.js',
      'CNAME',
      'assets/index-abc.js',
      'assets/index-abc.js.map',
      'assets/font-400.woff',
      'assets/font-400.woff2',
      'models/truck-heavy.glb.gz',
      'models/truck-heavy-lite.glb.gz',
      'models/body-heavy-1999.glb.gz',
      'models/body-heavy-1999-lite.glb.gz',
      'models/scenery.glb.gz',
      'brand/longlight-logo-dark.svg',
    ])
    expect(list).toEqual([
      'assets/font-400.woff2',
      'assets/index-abc.js',
      'brand/longlight-logo-dark.svg',
      'index.html',
      'models/body-heavy-1999-lite.glb.gz',
      'models/scenery.glb.gz',
      'models/truck-heavy-lite.glb.gz',
    ])
    // The full models are kept the first time the game loads them instead (src/pwa/sw.js).
    expect(isFullTruckModel('models/truck-heavy.glb.gz')).toBe(true)
    expect(isFullTruckModel('models/truck-light4x4.glb.gz')).toBe(true)
    expect(isFullTruckModel('models/truck-light4x4-lite.glb.gz')).toBe(false)
    expect(isFullTruckModel('models/body-light4x4-2011.glb.gz')).toBe(true)
    expect(isFullTruckModel('models/body-light4x4-2011-lite.glb.gz')).toBe(false)
    expect(isFullTruckModel('models/scenery.glb.gz')).toBe(false)
    // The worker is plain JavaScript, so it has its own copy of the pattern.
    const pattern = /models\\\/.*?\$/.exec(isFullTruckModel.toString())![0]
    expect(readFileSync(new URL('../src/pwa/sw.js', import.meta.url), 'utf8')).toContain(pattern)
  })

  it("deletes only this game's old caches, never another game's", () => {
    const names = ['bumpstop-aaaa', 'bumpstop-bbbb', 'laminar-1', 'mainline-2', 'longlight-3']
    expect(staleCaches(names, 'bumpstop-bbbb')).toEqual(['bumpstop-aaaa'])
  })

  it('the worker source keeps the same prefix and guards every delete', () => {
    const src = readFileSync(new URL('../src/pwa/sw.js', import.meta.url), 'utf8')
    expect(src).toContain(`const PREFIX = '${CACHE_PREFIX}'`)
    expect(src.match(/caches\.delete/g)).toHaveLength(1)
    expect(src).toMatch(/n\.startsWith\(PREFIX\)[^\n]*caches\.delete/)
  })

  it('the register code never clears storage wholesale', () => {
    const src = readFileSync(new URL('../src/pwa/register.ts', import.meta.url), 'utf8')
    expect(src).not.toContain('localStorage.clear')
    expect(src).toMatch(/startsWith\(CACHE_PREFIX\)\) await caches\.delete/)
  })
})

describe('a new version', () => {
  /** Runs the real worker's install with pretend caches: what does it download? */
  async function install(oldHashes: Record<string, string> | null): Promise<{ fetched: string[]; kept: Map<string, unknown> }> {
    const store = new Map<string, Map<string, unknown>>()
    const fetched: string[] = []
    const open = async (name: string) => {
      const m = store.get(name) ?? new Map<string, unknown>()
      store.set(name, m)
      return {
        match: async (k: string) => m.get(k),
        put: async (k: string, v: unknown) => void m.set(k, v),
        addAll: async (reqs: { url: string }[]) => reqs.forEach((r) => (fetched.push(r.url), m.set(r.url, 'new'))),
      }
    }
    const old = await open('bumpstop-old')
    for (const f of ['a.mp3', 'b.mp3', 'models/truck-heavy.glb.gz']) await old.put(f, `old ${f}`)
    if (oldHashes) await old.put('kept-hashes.json', { json: async () => oldHashes })
    let job: Promise<void> = Promise.resolve()
    const self = {
      __BUMPSTOP_CACHE__: 'bumpstop-new',
      __BUMPSTOP_FILES__: ['a.mp3', 'b.mp3', 'index.html'],
      __BUMPSTOP_HASHES__: { 'a.mp3': '1', 'b.mp3': '2', 'models/truck-heavy.glb.gz': '3' },
      addEventListener: (type: string, fn: (e: unknown) => void) => {
        if (type === 'install') fn({ waitUntil: (p: Promise<void>) => (job = p) })
      },
    }
    const Req = class { constructor(public url: string) {} }
    const src = readFileSync(new URL('../src/pwa/sw.js', import.meta.url), 'utf8')
    new Function('self', 'caches', 'Request', 'Response', src)(self, { open, keys: async () => [...store.keys()] }, Req, class {})
    await job
    return { fetched, kept: store.get('bumpstop-new')! }
  }

  it('copies unchanged sounds and models from the last version, and downloads the rest', async () => {
    const { fetched, kept } = await install({ 'a.mp3': '1', 'b.mp3': 'changed', 'models/truck-heavy.glb.gz': '3' })
    expect(fetched).toEqual(['b.mp3', 'index.html'])
    expect(kept.get('a.mp3')).toBe('old a.mp3')
    expect(kept.has('models/truck-heavy.glb.gz')).toBe(true)
    expect(kept.has('kept-hashes.json')).toBe(true)
  })

  it('downloads everything when the last version kept no fingerprints', async () => {
    expect((await install(null)).fetched).toEqual(['a.mp3', 'b.mp3', 'index.html'])
  })
})
