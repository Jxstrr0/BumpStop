import { describe, expect, it } from 'vitest'
import { NIGHTS } from '../src/data/nights'
import { RAID } from '../src/data/raids'
import { stockBuild } from '../src/sim/build'
import { autoJobs } from '../src/sim/career'
import { dryRuns, restAfter, restMood } from '../src/sim/nights'
import { bivouacHours, checkJobs, doJobs, driveStage, enterRaid, finishStage, jobHours, raidTruck, startStage, type Job, type RaidState } from '../src/sim/raid'

const build = stockBuild('light4x4')
const PACE = ['steady', 'steady', 'steady'] as const

/** A raid at its first bivouac. */
function firstNight(): RaidState {
  const state = enterRaid('summerRaid', build, 'gravelAce')
  const run = startStage(state, raidTruck(state), 'steady')
  driveStage(state, run, [...PACE])
  finishStage(state, run)
  return state
}
const work = (hours: number): Job => ({ kind: 'patchTire', part: 'tire', index: 0, hours, spare: null, cost: 0, damage: 0.4, after: 0.2 })

describe('harder nights (fresh idea 6)', () => {
  it('every hour of work costs sleep, and the hours past the crew’s cost more', () => {
    expect(restAfter(NIGHTS.even * 8, 8)).toBeCloseTo(1, 9)
    for (let h = 1; h <= 8 * (1 + NIGHTS.late); h++) expect(restAfter(h, 8)).toBeGreaterThan(restAfter(h - 1, 8))
    expect(restAfter(9, 8) - restAfter(8, 8)).toBeGreaterThan(2 * (restAfter(8, 8) - restAfter(7, 8)))
    expect(restMood(restAfter(0, 8))).toBe('rested')
    expect(restMood(restAfter(NIGHTS.even * 8, 8))).toBe('fair')
    expect(restMood(restAfter(8, 8))).toBe('tired')
    // A bigger crew does the same jobs in less of the night.
    expect(restAfter(6, 15)).toBeLessThan(restAfter(6, 8))
  })

  it('the crew can work late, but only so late, and the bots never do', () => {
    const state = firstNight()
    const late = work(RAID.bivouacHours * (1 + NIGHTS.late))
    expect(checkJobs(state, [late])?.kind).toBe('hours')
    expect(checkJobs(state, [late], true)).toBeNull()
    expect(checkJobs(state, [work(late.hours + 0.1)], true)?.kind).toBe('hours')
    expect(jobHours(autoJobs(state))).toBeLessThanOrEqual(bivouacHours(state))
  }, 30_000)

  it('a rested driver is quicker over the same road, and nothing else changes', () => {
    const drive = (rest: number | undefined) => {
      const state = firstNight()
      doJobs(state, [])
      if (rest === undefined) delete state.rest
      else state.rest = rest
      const run = startStage(state, raidTruck(state), 'steady')
      driveStage(state, run, [...PACE])
      return { state, run }
    }
    const plain = drive(undefined)
    const rested = drive(restAfter(0, 8))
    const stood = (r: typeof plain) => r.run.stops.reduce((sum, s) => sum + s.lost, 0) + r.run.fuel
    expect(rested.run.time).toBeLessThan(plain.run.time)
    expect((rested.run.time - stood(rested)) / (plain.run.time - stood(plain))).toBeGreaterThan(restAfter(0, 8) - 0.001)
    expect(rested.state.wear).toEqual(plain.state.wear)
  }, 30_000)

  it('remembers the night, and the crew worries about the part that is nearly done', () => {
    const state = firstNight()
    const look = () => {
      const looking = dryRuns(state, raidTruck(state))
      for (;;) {
        const step = looking.next()
        if (step.done) return step.value
      }
    }
    // Tomorrow is the rock country, and one tire is at the end of its life. Looking changes nothing.
    state.stage = 2
    state.wear.tire[1]!.damage = 0.999
    const before = structuredClone(state)
    expect(look().get('tire:1')).toBeGreaterThanOrEqual(NIGHTS.likely)
    expect(state).toEqual(before)
    doJobs(state, [])
    expect(state.rest).toBe(restAfter(0, RAID.bivouacHours))
  }, 30_000)
})
