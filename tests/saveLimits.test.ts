/**
 * What a hand-made save code can't do (security round, 2 December 2026): a
 * last-run line with a lap count no rig runs, a truck number that isn't a
 * whole number, and lists or nesting far past anything a real game makes.
 * Each must be turned away or trimmed, while a real run and a real career
 * still load exactly as before.
 */
import { describe, expect, it } from 'vitest'
import { RIGS } from '../src/data/rigs'
import { CAREER } from '../src/data/career'
import { SAVE } from '../src/data/save'
import { newSave, readSave } from '../src/persist/save'
import { buildTruck, stockBuild } from '../src/sim/build'
import { contractRaid, newCareer, offers, takeContract } from '../src/sim/career'
import { runLaps } from '../src/sim/laps'
import { fromCelsius } from '../src/sim/units'
import { privateerPaint, rivalPaint } from '../src/sim/livery'
import { enterRaid } from '../src/sim/raid'
import { rivalsIn } from '../src/sim/rivals'
import { keyMaxLaps, readGhost } from '../src/ui/lastRun'
import { inlineScriptHashes, pagePolicy, withPolicy } from '../src/pwa/pagePolicy'

const J = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T

/** A real last-run line, as the shop saves it. */
function realLine(rig: 'washboardLadder' | 'tortureLoop' | 'jumpRig' = 'tortureLoop') {
  const truck = buildTruck(stockBuild('light4x4'))
  const run = runLaps(truck.ride, truck.wear, RIGS[rig], 101, { airTemp: fromCelsius(20), trace: true })
  const last = run.laps[run.laps.length - 1]
  return J({
    kind: 'laps', broken: run.broken, brokenLap: run.brokenLap, laps: run.laps.length, lastSpeed: last?.speed ?? 0, stopped: false,
    trace: run.trace, history: run.history, ...(run.landings.length > 0 ? { landings: run.landings.map((l) => l.score) } : {}),
  })
}

/** A career on a prep contract with its raid under way. */
function contractSave() {
  const c = newCareer(7)
  const offer = offers(c).filter((x) => c.rep >= x.rep)[0]!
  takeContract(c, offer)
  return J({ ...newSave(), career: c, raid: contractRaid(c) })
}

describe('last-run lines', () => {
  it('keep a real run, on every loop', () => {
    for (const rig of ['washboardLadder', 'tortureLoop', 'jumpRig'] as const) {
      const line = realLine(rig)
      expect(readGhost(line, RIGS[rig].maxLaps)).toEqual(line)
    }
    // Three real rig runs: about 3 s here, past vitest's 5 s default on a busy
    // CI runner, so it gets the same room as the other sim-heavy tests.
  }, 60000)

  it('turn away lap counts no rig runs', () => {
    const line = realLine()
    for (const laps of [1e9, -1, 2.5, Number.NaN, Infinity, RIGS.tortureLoop.maxLaps + 1]) {
      expect(readGhost({ ...line, laps }, RIGS.tortureLoop.maxLaps)).toBeNull()
      expect(readGhost({ ...line, brokenLap: laps }, RIGS.tortureLoop.maxLaps)).toBeNull()
    }
    // The jump ramp runs fewer laps than the loops, so its own limit applies.
    expect(readGhost({ ...line, laps: RIGS.jumpRig.maxLaps + 1 }, keyMaxLaps('light4x4:jumpRig'))).toBeNull()
    expect(keyMaxLaps('career12:heavy:jumpRig')).toBe(RIGS.jumpRig.maxLaps)
  })

  it('turn away lists far longer than a run makes', () => {
    const line = realLine()
    const long = new Array(SAVE.maxGhostPoints + 1).fill(0)
    expect(readGhost({ ...line, history: { ...line.history, oil: long } })).toBeNull()
    expect(readGhost({ kind: 'shaker', points: new Array(SAVE.maxGhostPoints + 1).fill({ freq: 1, body: [0, 0], wheel: [0, 0] }) })).toBeNull()
  })
})

describe('truck numbers', () => {
  it('paint any number without throwing', () => {
    for (const n of [7, 0, -3, 2.5, 1e21, Number.NaN, Infinity]) expect(() => privateerPaint(n, 'heavy', 2000)).not.toThrow()
    expect(privateerPaint(7.9, 'heavy', 2000).body).toBe(privateerPaint(7, 'heavy', 2000).body)
  })

  it('must be whole numbers in a contract', () => {
    const save = contractSave()
    expect(() => readSave(J(save))).not.toThrow()
    const bad = J(save) as { career: { job: { contract: { number: number } } } }
    bad.career.job.contract.number = 2.5
    expect(() => readSave(bad)).toThrow()
  })

  it('must be whole numbers in a raid field', () => {
    const raid = enterRaid('summerRaid', stockBuild('light4x4'), 'veteran')
    const field = J(rivalsIn('light4x4'))
    const ok = J({ ...newSave(), raid: { ...raid, entry: { ...raid.entry, field } } })
    expect(() => readSave(ok)).not.toThrow()
    const bad = J(ok) as { raid: { entry: { field: { number: number }[] } } }
    bad.raid.entry.field[0]!.number = 0.5
    expect(() => readSave(bad)).toThrow()
    expect(() => rivalPaint({ ...field[0]!, number: 0.5 }, 'heavy', 2000)).not.toThrow()
  })
})

describe('save size limits', () => {
  it('keep a career to the news, hall and Long One lines the game itself keeps', () => {
    const save = contractSave() as ReturnType<typeof contractSave> & { career: { news: unknown[]; longOne: number[] } }
    const line = save.career.news[0] ?? { kind: 'skipped', year: 1985, raid: 'winterSprint' }
    save.career.news = new Array(5000).fill(line)
    save.career.longOne = new Array(5000).fill(1990)
    const loaded = readSave(save)
    expect(loaded.career!.news.length).toBeLessThanOrEqual(CAREER.logLength)
    expect(loaded.career!.longOne.length).toBe(SAVE.maxLongOneYears)
  })

  it('drop ghosts with long keys, too many entries or deep nesting, keeping real ones', () => {
    const line = realLine()
    let deep: unknown = 0
    for (let i = 0; i < 1_000_000; i++) deep = [deep]
    const ghosts: Record<string, unknown> = { 'light4x4:tortureLoop': line, ['x'.repeat(SAVE.maxGhostKeyChars + 1)]: line, deep }
    for (let i = 0; i < SAVE.maxGhosts + 50; i++) ghosts[`pad${i}`] = i
    const loaded = readSave({ ...newSave(), ghosts })
    expect(loaded.ghosts['light4x4:tortureLoop']).toEqual(line)
    expect(loaded.ghosts.deep).toBeUndefined()
    expect(Object.keys(loaded.ghosts).some((k) => k.length > SAVE.maxGhostKeyChars)).toBe(false)
    expect(Object.keys(loaded.ghosts).length).toBe(SAVE.maxGhosts)
    // What's kept can be written back: no nesting a save can't hold.
    expect(() => JSON.stringify(loaded)).not.toThrow()
  })
})

describe('the page policy', () => {
  const page = '<!doctype html><html><head><meta charset="UTF-8" /><script>a()</script><script type="module" src="./x.js"></script></head></html>'

  it('allows the game, its inline scripts by fingerprint and the visit counter, and nothing else', () => {
    const policy = pagePolicy(page)
    expect(inlineScriptHashes(page)).toHaveLength(1)
    expect(policy).toContain(`script-src 'self' ${inlineScriptHashes(page)[0]} https://static.cloudflareinsights.com;`)
    expect(policy).toContain('https://cloudflareinsights.com')
    expect(policy).toContain(' https://saves.longlight.games/v1/bumpstop/')
    expect(policy).toContain(' https://account.longlight.games/api/me')
    // Play counts (src/analytics.ts) may only post, so PostHog is on connect-src and nowhere else.
    expect(policy).toMatch(/connect-src [^;]* https:\/\/us\.i\.posthog\.com(;|$)/)
    expect(policy.match(/posthog/g)).toHaveLength(1)
    expect(policy).not.toContain("'unsafe-eval'")
    expect(policy).toContain("object-src 'none'")
  })

  it('goes in once, right after the charset line', () => {
    const out = withPolicy(page)
    expect(out.indexOf('Content-Security-Policy')).toBeGreaterThan(out.indexOf('charset'))
    expect(out.indexOf('Content-Security-Policy')).toBeLessThan(out.indexOf('<script'))
    expect(() => withPolicy(out)).toThrow()
  })
})
