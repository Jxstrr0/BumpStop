/**
 * Marathon stages (Kelbo picked them, 29 November 2026): some nights the
 * crew can't reach the bivouac, so the driver fixes the truck alone with
 * only what's on board. See `docs/MARATHON.md`.
 */
import { describe, expect, it } from 'vitest'
import { CLASS_WORK, DRIVERS, JOB_KINDS, JOBS, MARATHON, RAID, RAID_IDS, RAIDS } from '../src/data/raids'
import { RECOVERY } from '../src/data/recovery'
import { GRIME } from '../src/data/grime'
import { stockBuild } from '../src/sim/build'
import {
  bivouacHours, bivouacJobs, checkJobs, doJobs, enterRaid, isMarathonNight, marathonLastNight, marathonTonight, nightSpares,
  rivalMarathonRisk, type RaidState,
} from '../src/sim/raid'
import type { TruckBuild } from '../src/data/kit'

/** A raid parked at the bivouac after `stages` stages, with some damage to fix. */
function atNight(raid: 'summerRaid' | 'winterRaid' | 'longOne', stages: number, build: TruckBuild = stockBuild('light4x4'), driver: 'veteran' | 'mechanic' = 'veteran', extra = {}): RaidState {
  const state = enterRaid(raid, build, driver, extra)
  state.stage = stages
  state.phase = 'bivouac'
  state.wear.tire[0]!.damage = 0.9
  state.wear.mount[1]!.damage = 0.6
  state.wear.frame[1]!.damage = 0.4
  state.cond.oil[0] = 0.5
  state.cond.spring[1] = 0.3
  state.under.sump = 0.4
  return state
}

function withKit(cls: 'light4x4', spares: string, recovery: string): TruckBuild {
  const b = stockBuild(cls)
  b.parts.spares = spares
  b.parts.recovery = recovery
  return b
}

describe('which nights are marathon nights', () => {
  it('sit inside each raid, never on the rest day or after the last stage', () => {
    let any = 0
    for (const id of RAID_IDS) {
      const raid = RAIDS[id]
      for (const n of raid.marathonAfter ?? []) {
        any++
        expect(n).toBeGreaterThanOrEqual(1)
        expect(n).toBeLessThan(raid.stages.length)
        expect(n).not.toBe(raid.restAfter)
      }
    }
    expect(any).toBeGreaterThan(0)
    // The free-play long raids have one each; the sprints are too short for one.
    expect(RAIDS.summerRaid.marathonAfter).toHaveLength(1)
    expect(RAIDS.winterRaid.marathonAfter).toHaveLength(1)
    expect(RAIDS.summerSprint.marathonAfter).toBeUndefined()
    expect(RAIDS.longOne.marathonAfter).toHaveLength(2)
  })

  it('tells the morning before, the night, and the morning after apart', () => {
    const n = RAIDS.summerRaid.marathonAfter![0]!
    const state = enterRaid('summerRaid', stockBuild('light4x4'), 'veteran')
    state.stage = n - 1
    expect(marathonTonight(state)).toBe(true)
    expect(marathonLastNight(state)).toBe(false)
    state.stage = n
    state.phase = 'bivouac'
    expect(isMarathonNight(state)).toBe(true)
    doJobs(state, [])
    expect(isMarathonNight(state)).toBe(false)
    expect(marathonTonight(state)).toBe(false)
    expect(marathonLastNight(state)).toBe(true)
    state.stage = n - 2
    state.phase = 'bivouac'
    expect(isMarathonNight(state)).toBe(false)
  })
})

describe('a night with no crew', () => {
  const n = RAIDS.summerRaid.marathonAfter![0]!

  it('gives the driver a few hours, whatever the garage’s crew has', () => {
    const night = atNight('summerRaid', n, stockBuild('light4x4'), 'veteran', { hours: RAID.bivouacHours + 4 })
    expect(bivouacHours(night)).toBe(MARATHON.hours)
    const crewed = atNight('summerRaid', n - 1, stockBuild('light4x4'), 'veteran', { hours: RAID.bivouacHours + 4 })
    expect(bivouacHours(crewed)).toBe(RAID.bivouacHours + 4)
  })

  it('loses the sweep truck’s hours too, but never all of them', () => {
    const night = atNight('summerRaid', n)
    night.results = Array.from({ length: n }, () => ({
      time: 1, paces: ['steady'], stops: [], late: false, limped: false, rivals: [],
    }))
    night.results[n - 1]!.stops.push({ leg: 0, at: 100, kind: 'bogged', corner: -1, zone: null, lost: 0, fix: 'sweep', estimated: false, depth: 1 })
    expect(bivouacHours(night)).toBe(Math.max(MARATHON.minHours, MARATHON.hours - RECOVERY.sweepHours))
    expect(bivouacHours(night)).toBeGreaterThan(0)
  })

  it('only offers the jobs one person can do with what’s on board, and nothing to pay for', () => {
    const night = bivouacJobs(atNight('summerRaid', n))
    const crewed = bivouacJobs(atNight('summerRaid', n - 1))
    expect(night.every((j) => JOBS[j.kind].who !== 'crew')).toBe(true)
    expect(night.every((j) => j.cost === 0)).toBe(true)
    expect(crewed.every((j) => JOBS[j.kind].who !== 'driver')).toBe(true)
    const kinds = new Set(night.map((j) => j.kind))
    // The driver can swap a tire, bolt a plate on, and wind the spring preload back up...
    expect(kinds.has('newTire') || kinds.has('patchTire')).toBe(true)
    expect(kinds.has('plateMount')).toBe(true)
    expect(kinds.has('plateFrame')).toBe(true)
    expect(kinds.has('resetSprings')).toBe(true)
    // ...but no welder, no oil, no press, no parts shop.
    for (const k of ['weldMount', 'weldFrame', 'freshOil', 'newSprings', 'weldSump', 'rebuildShock'] as const) expect(kinds.has(k)).toBe(false)
    // A crew welds properly instead of plating.
    expect(crewed.some((j) => j.kind === 'weldMount')).toBe(true)
    expect(crewed.some((j) => j.kind === 'plateMount')).toBe(false)
    // A plate holds less well than a weld.
    expect(JOBS.plateMount.keep).toBeGreaterThan(JOBS.weldMount.keep)
    expect(JOBS.plateFrame.keep).toBeGreaterThan(JOBS.weldFrame.keep)
  })

  it('works at one person’s pace: slower than the crew, quicker for a mechanic or with a jack', () => {
    const job = (s: RaidState, kind: string) => bivouacJobs(s).find((j) => j.kind === kind)!
    const vet = atNight('summerRaid', n, withKit('light4x4', 'lightKit', 'shovelOnly'))
    expect(job(vet, 'plateMount').hours).toBeCloseTo(JOBS.plateMount.hours * CLASS_WORK.light4x4 * MARATHON.work * DRIVERS.veteran.fixTime)
    const mech = atNight('summerRaid', n, withKit('light4x4', 'lightKit', 'shovelOnly'), 'mechanic')
    expect(job(mech, 'plateMount').hours).toBeLessThan(job(vet, 'plateMount').hours)
    const jack = atNight('summerRaid', n, withKit('light4x4', 'lightKit', 'laddersJack'))
    expect(job(jack, 'newTire').hours).toBeCloseTo(job(vet, 'newTire').hours * RECOVERY.jackFix)
    // The jack doesn't help with a plate.
    expect(job(jack, 'plateMount').hours).toBeCloseTo(job(vet, 'plateMount').hours)
    // The crew is quicker than one tired driver.
    const crewed = atNight('summerRaid', n - 1, withKit('light4x4', 'lightKit', 'shovelOnly'))
    expect(job(crewed, 'newTire').hours).toBeLessThan(job(vet, 'newTire').hours)
  })

  it('can only fit the spares that ride on the truck', () => {
    const extra = { extraSpares: { tire: 2, shock: 0, cv: 0 } }
    const night = atNight('summerRaid', n, withKit('light4x4', 'lightKit', 'shovelOnly'), 'veteran', extra)
    expect(night.spares.tire).toBe(3)
    expect(nightSpares(night).tire).toBe(1)
    const crewed = atNight('summerRaid', n - 1, withKit('light4x4', 'lightKit', 'shovelOnly'), 'veteran', extra)
    expect(nightSpares(crewed).tire).toBe(3)
    // With no spares on board there's no new tire, only a patch.
    const bare = atNight('summerRaid', n, withKit('light4x4', 'noSpares', 'shovelOnly'))
    const tire = bivouacJobs(bare).find((j) => j.kind === 'newTire')!
    expect(checkJobs(bare, [tire])).toEqual({ kind: 'spare', spare: 'tire' })
    const patch = bivouacJobs(bare).find((j) => j.kind === 'patchTire')!
    expect(checkJobs(bare, [patch])).toBeNull()
  })

  it('does the jobs and leaves the rest worn for tomorrow', () => {
    const night = atNight('summerRaid', n, withKit('light4x4', 'lightKit', 'laddersJack'), 'mechanic')
    const jobs = bivouacJobs(night)
    const pick = [jobs.find((j) => j.kind === 'newTire')!, jobs.find((j) => j.kind === 'plateMount')!]
    expect(checkJobs(night, pick)).toBeNull()
    const spent = night.spent
    doJobs(night, pick)
    expect(night.wear.tire[0]!.damage).toBe(0)
    expect(night.wear.mount[1]!.damage).toBeCloseTo(0.6 * JOBS.plateMount.keep)
    expect(night.spares.tire).toBe(0)
    expect(night.spent).toBe(spent)
    // The oil and the dent wait for the crew.
    expect(night.cond.oil[0]).toBe(0.5)
    expect(night.under.sump).toBe(0.4)
    expect(night.phase).toBe('morning')
  })
})

describe('around the marathon', () => {
  it('the rivals get into more trouble the day after, and the truck stays dirty', () => {
    const raid = RAIDS.summerRaid
    const n = raid.marathonAfter![0]!
    expect(rivalMarathonRisk(raid, n)).toBe(MARATHON.rivalRisk)
    expect(rivalMarathonRisk(raid, n - 1)).toBe(1)
    expect(rivalMarathonRisk(RAIDS.summerSprint, 1)).toBe(1)
    for (const k of ['mud', 'dust'] as const) expect(GRIME.marathon[k]).toBeGreaterThan(GRIME.overnight[k])
  })

  it('every job says who can do it', () => {
    for (const k of JOB_KINDS) expect(['crew', 'both', 'driver']).toContain(JOBS[k].who)
  })
})
