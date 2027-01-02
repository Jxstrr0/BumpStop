// Anonymous play counts (src/analytics.ts): only plain facts leave, only from the
// live address, never on itch or when switched off, and the switch is never a save key.
import { readdirSync, readFileSync } from 'node:fs'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { AN_HOST, AN_KEY, AN_URL, bareUrl, clean, goodName, onItch, playCountsPref, playCountsShown, setPlayCounts, shouldSend, track } from '../src/analytics'
import { frameTime, smoothFacts, SmoothWatch } from '../src/render/tiers'

/** A pretend localStorage. */
function memory(): Storage {
  const m = new Map<string, string>()
  return {
    get length() { return m.size },
    clear: () => m.clear(),
    getItem: (k) => m.get(k) ?? null,
    key: (i) => [...m.keys()][i] ?? null,
    removeItem: (k) => void m.delete(k),
    setItem: (k, v) => void m.set(k, v),
  }
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('clean', () => {
  it('keeps numbers, true or false and short plain words', () => {
    expect(clean({ place: 3, career: true, how: 'continue', load_s: 1.4, v: '1.48.0.0' })).toEqual({ place: 3, career: true, how: 'continue', load_s: 1.4, v: '1.48.0.0' })
  })

  it('drops odd keys, odd values, codes and typed text', () => {
    expect(clean({
      Place: 1, 'bad-key': 1, a_very_long_key_name_over_24: 1,
      nan: NaN, inf: Infinity, nil: null, obj: { a: 1 }, list: [1], fn: () => 1,
      code: 'BMP1:abc/def==', build: 'BMPT1:x?y', mail: 'me@example.com', name: '<b>Hi</b>',
      long: 'x'.repeat(41), empty: '',
    })).toEqual({})
    expect(clean(null)).toEqual({})
    expect(clean('text')).toEqual({})
  })

  it('names notes in lower-case words', () => {
    expect(goodName('raid_finished')).toBe(true)
    expect(goodName('$pageview')).toBe(true)
    expect(goodName('Raid finished')).toBe(false)
    expect(goodName('raid-1')).toBe(false)
    expect(goodName('x'.repeat(33))).toBe(false)
  })

  it('cuts the query and the # off an address', () => {
    expect(bareUrl('https://example.com/a/b?code=BMP1:x#y')).toBe('https://example.com/a/b')
    expect(bareUrl('')).toBe('')
  })
})

describe('how smoothly it runs', () => {
  /** The word after `seconds` of frames at `fps`. */
  const after = (fps: number, seconds: number, w = new SmoothWatch()) => {
    for (let i = 0; i < fps * seconds + 1; i++) w.sample(1 / fps)
    return w.word()
  }

  it('is one word against 60 a second, never a number', () => {
    expect(after(120, 6)).toBe('smooth')
    expect(after(60, 6)).toBe('smooth')
    expect(after(52, 6)).toBe('smooth')
    expect(after(48, 6)).toBe('okay')
    expect(after(34, 7)).toBe('okay')
    expect(after(30, 6)).toBe('slow')
  })

  it('says nothing until five seconds have been seen, and the middle second decides', () => {
    expect(after(60, 4)).toBeNull()
    const w = new SmoothWatch()
    after(60, 6, w)
    expect(after(20, 3, w)).toBe('smooth')
    // A tab switch isn't a frame.
    for (let i = 0; i < 50; i++) expect(w.sample(3)).toBeNull()
    expect(w.word()).toBe('smooth')
  })
})

describe('on or off', () => {
  it('sends only from the live address, never on itch, never when switched off', () => {
    expect(AN_HOST).toBe('bumpstop.longlight.games')
    expect(shouldSend('bumpstop.longlight.games', 'on')).toBe(true)
    expect(shouldSend('bumpstop.longlight.games', 'off')).toBe(false)
    for (const host of ['localhost', '127.0.0.1', 'jxstrr0.github.io', 'bumpstop.longlight.games.evil.com', 'html-classic.itch.zone', 'kelbo.itch.io', '']) {
      expect(shouldSend(host, 'on')).toBe(false)
    }
    expect(onItch('html-classic.itch.zone')).toBe(true)
    expect(onItch('v6p9d9t4.ssl.hwcdn.net')).toBe(true)
    expect(onItch('bumpstop.longlight.games')).toBe(false)
    expect(playCountsShown('kelbo.itch.io')).toBe(false)
    expect(playCountsShown('bumpstop.longlight.games')).toBe(true)
  })

  it('stores "off" only while off, and nothing at all while on', () => {
    const s = memory()
    expect(playCountsPref(s)).toBe('on')
    setPlayCounts(false, s)
    expect(s.getItem(AN_KEY)).toBe('off')
    expect(playCountsPref(s)).toBe('off')
    setPlayCounts(true, s)
    expect(s.length).toBe(0)
    expect(playCountsPref(s)).toBe('on')
    expect(playCountsPref(undefined)).toBe('on')
    expect(AN_KEY).toBe('bumpstop.analytics')
  })

  it('the switch is never a save key: nothing else in the game reads it', () => {
    const files = (dir: string): string[] => readdirSync(new URL(`../src/${dir}`, import.meta.url), { withFileTypes: true })
      .flatMap((e) => (e.isDirectory() ? files(`${dir}${e.name}/`) : [`${dir}${e.name}`]))
    for (const f of files('')) {
      if (f === 'analytics.ts') continue
      const src = readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8')
      expect(src, f).not.toContain('bumpstop.analytics')
    }
  })
})

describe('sending', () => {
  function stubPage(host: string) {
    const fetch = vi.fn(() => Promise.resolve(new Response('')))
    vi.stubGlobal('location', { hostname: host, host, pathname: '/', origin: `https://${host}` })
    vi.stubGlobal('navigator', { userAgent: 'Mozilla/5.0 (iPhone) Safari/604.1', language: 'en-CA' })
    vi.stubGlobal('document', { referrer: 'https://longlight.games/games?x=1' })
    vi.stubGlobal('window', { matchMedia: () => ({ matches: false }) })
    vi.stubGlobal('screen', { width: 390, height: 844 })
    vi.stubGlobal('innerWidth', 390)
    vi.stubGlobal('innerHeight', 760)
    vi.stubGlobal('localStorage', memory())
    vi.stubGlobal('__GAME_VERSION__', '9.9.9.9')
    vi.stubGlobal('fetch', fetch)
    return fetch
  }

  it('sends nothing off the live address', () => {
    vi.useFakeTimers()
    const fetch = stubPage('localhost')
    track('game_ready', { load_s: 1 })
    vi.advanceTimersByTime(2000)
    expect(fetch).not.toHaveBeenCalled()
  })

  it('batches cookieless notes into one POST 1.5 s later, with no id and no query', () => {
    vi.useFakeTimers()
    const fetch = stubPage(AN_HOST)
    track('game_ready', { load_s: 1.2 })
    track('game_started', { how: 'new', first: true, code: 'BMP1:ab/c==' })
    vi.advanceTimersByTime(1400)
    expect(fetch).not.toHaveBeenCalled()
    vi.advanceTimersByTime(200)
    expect(fetch).toHaveBeenCalledTimes(1)
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe(AN_URL)
    expect(init).toMatchObject({ method: 'POST', credentials: 'omit', keepalive: true, headers: { 'Content-Type': 'text/plain' } })
    const body = JSON.parse(String(init.body)) as { api_key: string; batch: { event: string; properties: Record<string, unknown> }[] }
    expect(body.api_key).toMatch(/^phc_/)
    expect(body.batch.map((n) => n.event)).toEqual(['game_ready', 'game_started'])
    const p = body.batch[1]!.properties
    expect(p).toMatchObject({
      distinct_id: '$posthog_cookieless', $cookieless_mode: true, $process_person_profile: false, $lib: 'longlight-lite',
      site: AN_HOST, version: '9.9.9.9', pwa: false, how: 'new', first: true,
      $referrer: 'https://longlight.games/games', $referring_domain: 'longlight.games', $device_type: 'Mobile', $os: 'iOS',
    })
    expect(typeof p.played_s).toBe('number')
    expect(p.code).toBeUndefined()
  })

  it('a finished raid carries the word and the tier, and nothing more', () => {
    vi.useFakeTimers()
    const fetch = stubPage(AN_HOST)
    expect(smoothFacts()).toEqual({ tier: 'full' })
    for (let i = 0; i < 400; i++) frameTime(1 / 60)
    expect(smoothFacts()).toEqual({ tier: 'full', fps: 'smooth' })
    expect(clean(smoothFacts())).toEqual(smoothFacts())
    track('raid_finished', { place: 2, ...smoothFacts() })
    vi.advanceTimersByTime(1600)
    const [, init] = fetch.mock.calls[0] as unknown as [string, RequestInit]
    const note = (JSON.parse(String(init.body)) as { batch: { properties: Record<string, unknown> }[] }).batch[0]!
    expect(note.properties).toMatchObject({ place: 2, fps: 'smooth', tier: 'full' })
  })

  it('switching off drops what is waiting and sends no more', () => {
    vi.useFakeTimers()
    const fetch = stubPage(AN_HOST)
    track('game_ready', { load_s: 1 })
    setPlayCounts(false)
    track('raid_finished', { place: 1 })
    vi.advanceTimersByTime(2000)
    expect(fetch).not.toHaveBeenCalled()
  })

  it('judges a view by the true gap between frames, not the shorter time since it finished drawing', async () => {
    vi.resetModules()
    stubPage(AN_HOST)
    const tiers = await import('../src/render/tiers')
    // 38 pictures a second, each leaving only half its gap outside the drawing (the Build tab).
    for (let i = 0; i < 38 * 7; i++) tiers.frameTime(1 / 76, 1 / 38)
    expect(tiers.smoothFacts().fps).toBe('okay')
  })
})
