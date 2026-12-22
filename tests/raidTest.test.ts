/**
 * The next-raid test (Kelbo picked it, 22 December 2026): a raid's own rough
 * ground and air as a rig in the shop.
 */
import { describe, expect, it } from 'vitest'
import { CLASSES } from '../src/data/classes'
import { PACE_CHECK } from '../src/data/paceCheck'
import { PACE_SPEED, RAID_IDS, RAIDS, STEADY_KMH } from '../src/data/raids'
import { RAID_TEST, RIGS } from '../src/data/rigs'
import { SAVE } from '../src/data/save'
import { GHOST_RIGS } from '../src/persist/ghost'
import { buildTruck, stockBuild } from '../src/sim/build'
import { lapLength, runLaps } from '../src/sim/laps'
import { raidTest, raidTestSeed } from '../src/sim/raidTest'
import { fromCelsius, kmhToMs } from '../src/sim/units'
import { inHand } from '../src/ui/report'

const every = RAID_IDS.flatMap((raid) => CLASSES.map((c) => ({ raid, cls: c.id, test: raidTest(RAIDS[raid], c.id) })))

describe('the next-raid test', { timeout: 60_000 }, () => {
  it('drives every kind of rough ground the raid has, once a lap, and nothing it doesn’t', () => {
    for (const { raid, test } of every) {
      const on = new Set(RAIDS[raid].stages.flatMap((s) => s.segments.map((x) => x.ground)).filter((g) => !PACE_CHECK.skip.includes(g)))
      expect(test.rig.pieces.map((p) => p.ground).sort(), raid).toEqual([...on].sort())
      expect(lapLength(test.rig)).toBeGreaterThan(RAID_TEST.lap * 0.9)
      expect(lapLength(test.rig)).toBeLessThan(RAID_TEST.lap * 1.4)
    }
  })

  it('runs lap 2 at the raid’s Steady speeds and lap 3 at about Push', () => {
    for (const { cls, test } of every) {
      const { rig } = test
      for (const p of rig.pieces) expect((rig.startSpeed + rig.speedStep) * p.pace).toBeCloseTo(kmhToMs(STEADY_KMH[cls][p.ground]), 9)
      expect((rig.startSpeed + 2 * rig.speedStep) / test.steady).toBeCloseTo(PACE_SPEED.push, 1)
    }
  })

  it('takes the raid’s own air: the coldest stage in winter, the hottest in summer', () => {
    expect(raidTest(RAIDS.winterSprint, 'light4x4')).toMatchObject({ airC: -28, stage: 2 })
    expect(raidTest(RAIDS.summerRaid, 'light4x4')).toMatchObject({ airC: 28, stage: 3 })
  })

  it('is the same road every run, and the cold shows in the oil', () => {
    const truck = buildTruck(stockBuild('light4x4'))
    const go = (raid: 'winterSprint' | 'summerRaid') => {
      const test = raidTest(RAIDS[raid], 'light4x4')
      return runLaps(truck.ride, truck.wear, test.rig, raidTestSeed(raid, 'light4x4'), { airTemp: fromCelsius(test.airC), trace: false })
    }
    const cold = go('winterSprint')
    expect(go('winterSprint')).toEqual(cold)
    const hottest = (run: typeof cold) => Math.max(...run.history.oil)
    expect(hottest(cold)).toBeLessThan(hottest(go('summerRaid')) - 40)
    // A last run has to fit the save's limit, like the other rigs' (saveLimits.test.ts).
    expect(cold.history.oil.length).toBeLessThanOrEqual(SAVE.maxGhostPoints)
  })

  it('has no ghost to race, because its road moves on with the calendar', () => {
    expect([...GHOST_RIGS]).toEqual(Object.keys(RIGS))
  })

  it('says what’s in hand: not enough below Push’s reach, plenty when it lasts', () => {
    expect(inHand(1.1, true)).toBe('hot')
    expect(inHand(1.5, true)).toBe('warm')
    expect(inHand(1.9, true)).toBe('cool')
    expect(inHand(2.4, false)).toBe('cool')
  })
})
