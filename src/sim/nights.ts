/**
 * The night's trade (fresh idea 6, 22 December 2026): every hour the crew works
 * is an hour the driver doesn't sleep, so a night is a choice between a fresher
 * truck and a fresher driver. Numbers in `src/data/nights.ts`.
 */
import { NIGHTS } from '../data/nights'
import type { BuiltTruck } from './build'
import { axleOf } from './condition'
import { advanceStage, leaveCheckpoint, raidSeed, startStage, zoneIndex, type RaidState } from './raid'

/**
 * How long tomorrow's driving takes after a night with `worked` of its `hours`
 * worked: 1 is an ordinary day, below 1 is a rested driver, above 1 a tired one.
 */
export function restAfter(worked: number, hours: number): number {
  const share = worked / hours
  return 1 + NIGHTS.swing * (Math.min(1, share) - NIGHTS.even + Math.max(0, share - 1) * NIGHTS.lateCost)
}

/** Rested, an ordinary day, or tired. */
export type RestMood = 'rested' | 'fair' | 'tired'

export function restMood(rest: number): RestMood {
  return rest <= 1 - NIGHTS.tell ? 'rested' : rest >= 1 + NIGHTS.tell ? 'tired' : 'fair'
}

/** In how many of the dry runs each part gave trouble, by `<part>:<index>` as in a night's jobs. */
export type Trouble = ReadonlyMap<string, number>

/**
 * The crew goes over tomorrow's roads: tomorrow's stage driven `NIGHTS.dryRuns`
 * times at Steady with the truck as it stands tonight, on other seeds than the
 * real one, so it's a fair guess and not a peek. Breaks come in bursts (one bad
 * landing, one sharp rock), so wear alone doesn't tell which part goes next.
 * It yields after every piece of ground, so a screen can stay awake in between.
 */
export function* dryRuns(state: RaidState, fresh: BuiltTruck): Generator<undefined, Trouble> {
  const trouble = new Map<string, number>()
  for (let k = 1; k <= NIGHTS.dryRuns; k++) {
    const tomorrow = structuredClone(state)
    tomorrow.entry.seed = raidSeed(state) + k * 7919
    tomorrow.phase = 'morning'
    const run = startStage(tomorrow, fresh, 'steady')
    while (run.status !== 'finished') {
      if (run.status === 'checkpoint') leaveCheckpoint(run, 'steady')
      else advanceStage(tomorrow, run)
      yield
    }
    const gave = new Set<string>()
    for (const s of run.stops) {
      if (s.kind === 'fade') gave.add(`oil:${axleOf(s.corner)}`)
      else if (s.kind === 'frame') gave.add(`frame:${zoneIndex(s.zone)}`)
      else if (s.corner >= 0) gave.add(`${s.kind}:${s.corner}`)
    }
    for (const part of gave) trouble.set(part, (trouble.get(part) ?? 0) + 1)
  }
  return trouble
}
