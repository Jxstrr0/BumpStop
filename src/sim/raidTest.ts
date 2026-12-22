/**
 * The next-raid test (Kelbo picked it, 22 December 2026): a raid's own rough
 * ground as one lap in the shop, in the raid's own air. The other rigs are
 * always the same ground on a mild summer day, so none of them says how a
 * truck will take a frozen lake road at −28 °C. Numbers: `RAID_TEST` in
 * `src/data/rigs.ts`; the laps are driven by `laps.ts` like any other rig.
 */
import type { ClassId } from '../data/classes'
import { RAIDS, STEADY_KMH, type RaidGround, type RaidId } from '../data/raids'
import { RAID_TEST, type Rig } from '../data/rigs'
import { groundsToCheck } from './paceCheck'
import { hashString } from './rng'
import { kmhToMs } from './units'

export interface RaidTest {
  raid: RaidId
  rig: Rig
  /** Air for the whole run (°C): the raid's coldest stage in winter, its hottest in summer. */
  airC: number
  /** That stage's place in the raid (0 is the first): the test is set in its country. */
  stage: number
  /** The raid's rough ground, in the order it first turns up. */
  grounds: RaidGround[]
  /** The average speed round the lap when every piece is driven at its Steady speed (m/s): a lap at this speed is the raid's Steady. */
  steady: number
}

export function raidTest(raid: RaidId, cls: ClassId): RaidTest {
  const { season, stages } = RAIDS[raid]
  const segments = stages.flatMap((s) => s.segments)
  const grounds = groundsToCheck(segments.map((x) => x.ground))
  const km = grounds.map((g) => segments.reduce((sum, x) => sum + (x.ground === g ? x.km : 0), 0))
  const total = km.reduce((a, b) => a + b, 0)
  const lengths = km.map((k) => Math.max(RAID_TEST.leastPiece, Math.round((RAID_TEST.lap * k) / total)))
  const speeds = grounds.map((g) => kmhToMs(STEADY_KMH[cls][g]))
  const steady = lengths.reduce((a, b) => a + b, 0) / lengths.reduce((sum, m, i) => sum + m / speeds[i]!, 0)
  const airs = stages.map((s) => s.airC)
  const airC = season === 'winter' ? Math.min(...airs) : Math.max(...airs)
  return {
    raid,
    rig: {
      id: 'raidTest',
      pieces: grounds.map((ground, i) => ({ ground, length: lengths[i]!, pace: speeds[i]! / steady })),
      startSpeed: RAID_TEST.firstLap * steady,
      speedStep: RAID_TEST.step * steady,
      maxLaps: RAID_TEST.maxLaps,
    },
    airC,
    stage: airs.indexOf(airC),
    grounds,
    steady,
  }
}

/** The test's road: the same every run for a raid and class, so a re-run shows exactly what a fix changed. */
export function raidTestSeed(raid: RaidId, cls: ClassId): number {
  return hashString(`raid-test:${raid}:${cls}`)
}
