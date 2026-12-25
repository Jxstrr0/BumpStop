/**
 * Finds Shakedown's days (`src/data/shakedownDays.ts`): makes up trucks and
 * roads, drives them, and keeps the ones that make a good puzzle:
 *
 * 1. the truck breaks as handed over, after at least two laps;
 * 2. the fault is what costs it: with its settings put right it goes
 *    `SORTED_GAIN` farther;
 * 3. a better tune (from the search below) goes at least `BEST_GAIN` farther.
 *
 * Run it again whenever a change to the sim moves a distance
 * (`tests/shakedown.test.ts` says so). About 20 minutes on four cores (delete
 * old `/tmp/shakedown-*` files first):
 *
 *   for i in 0 1 2 3; do SD_PART=$i npx vitest run --config vitest.harness.config.ts shakedown & done; wait
 *   node scripts/harness/shakedown-list.mjs
 *
 * Days people have already played keep their truck and road, with their
 * distances driven again: before the list, for the first 3 days,
 *
 *   SD_KEEP=3 npx vitest run --config vitest.harness.config.ts shakedown
 */
import { appendFileSync, writeFileSync } from 'node:fs'
import { it } from 'vitest'
import type { ClassId } from '../../src/data/classes'
import type { GroundId } from '../../src/data/ground'
import { AXLE_KEYS, type TruckBuild } from '../../src/data/kit'
import { FAULTS, SHAKEDOWN, type FaultId, type ShakedownDay } from '../../src/data/shakedown'
import { SHAKEDOWN_DAYS } from '../../src/data/shakedownDays'
import { buildTruck, tidyBuild } from '../../src/sim/build'
import { lapLength, runLaps } from '../../src/sim/laps'
import { Rng } from '../../src/sim/rng'
import { handedTruck, settingSpan, shakedownRig, sortedTruck } from '../../src/sim/shakedown'
import { fromCelsius } from '../../src/sim/units'

const PARTS = 4
const SORTED_GAIN = 1.25
const BEST_GAIN = 1.25
/** Tries at a better tune, after the sorted truck. */
const SEARCH = 36

const CLASSES: readonly ClassId[] = ['light4x4', 'heavy', 'sxs']
const DAMPERS = ['remoteReservoir', 'bypass', 'bypass', 'internalBypass'] as const
const TIRES = ['rallyTires', 'rallyTires', 'allTerrain', 'heavyPly'] as const
/** Ground, the length of a piece (m) and the share of the lap speed it's driven at. */
const GROUNDS: readonly (readonly [GroundId, number, number, number])[] = [
  ['whoops', 300, 500, 0.9],
  ['rocks', 150, 300, 0.6],
  ['jumps', 350, 500, 1],
  ['rough', 300, 600, 1],
  ['washboard', 200, 500, 1],
]
const START: Record<ClassId, readonly [number, number]> = { light4x4: [30, 50], heavy: [30, 50], sxs: [40, 65] }

type Idea = Omit<ShakedownDay, 'handed' | 'best'>

function idea(rng: Rng): Idea {
  const cls = rng.pick(CLASSES)
  const grounds = [...GROUNDS]
  const road: [GroundId, number, number][] = []
  for (let n = rng.int(2, 3); n > 0; n--) {
    const [ground, lo, hi, pace] = grounds.splice(rng.int(0, grounds.length - 1), 1)[0]!
    road.push([ground, rng.int(lo / 50, hi / 50) * 50, pace])
  }
  const ids = Object.keys(FAULTS) as FaultId[]
  const faults: FaultId[] = []
  const used = new Set<string>()
  for (let n = rng.int(1, 3); n > 0; n--) {
    const id = rng.pick(ids)
    const setting = FAULTS[id][0].setting
    if (used.has(setting)) continue
    used.add(setting)
    faults.push(id)
  }
  const [lo, hi] = START[cls]
  return { cls, dampers: rng.pick(DAMPERS), tires: rng.pick(TIRES), faults, road, start: rng.int(lo / 5, hi / 5) * 5, seed: rng.int(1, 999999) }
}

function drive(day: Idea, b: TruckBuild): number {
  const t = buildTruck(b)
  return runLaps(t.ride, t.wear, shakedownRig(day), day.seed, { airTemp: fromCelsius(SHAKEDOWN.airC) }).wear.distance
}

/** A better tune than the sorted truck: random steps, kept when they go farther. */
function search(day: Idea, from: TruckBuild, distance: number, whole: number, rng: Rng): number {
  let best = from
  let far = distance
  for (let n = 0; n < SEARCH && far < whole; n++) {
    const b = structuredClone(best)
    for (let k = rng.int(1, 3); k > 0; k--) {
      const setting = rng.pick(AXLE_KEYS)
      const [lo, hi] = settingSpan(b, setting)
      const by = rng.range(-0.4, 0.4) * (hi - lo)
      const axles = rng.pick([['front'], ['rear'], ['front', 'rear'], ['front', 'rear']] as const)
      for (const axle of axles) b[axle][setting] += by
    }
    const next = tidyBuild(b)
    const d = drive(day, next)
    if (d > far) {
      far = d
      best = next
    }
  }
  return far
}

const KEEP = Number(process.env.SD_KEEP ?? 0)

it.runIf(KEEP > 0)('drives the days already played again', () => {
  const root = new Rng(20261226)
  const lines = SHAKEDOWN_DAYS.slice(0, KEEP).map((day, i) => {
    const whole = lapLength(shakedownRig(day)) * SHAKEDOWN.maxLaps * 0.995
    const handed = drive(day, handedTruck(day))
    const sorted = sortedTruck(day)
    const right = drive(day, sorted)
    const best = search(day, sorted, right, whole, root.fork(`kept-${i}`))
    return JSON.stringify({ n: i, ...day, handed: Math.round(handed), sorted: Math.round(right), best: Math.round(best) })
  })
  writeFileSync('/tmp/shakedown-keep.jsonl', `${lines.join('\n')}\n`)
})

it.runIf(KEEP === 0)('finds good days', () => {
  const part = Number(process.env.SD_PART ?? 0)
  const want = Number(process.env.SD_WANT ?? 45)
  const out = `/tmp/shakedown-${part}.jsonl`
  const root = new Rng(20261225)
  const why = { lasted: 0, early: 0, faultCheap: 0, kept: 0 }
  for (let n = part; why.kept < want; n += PARTS) {
    const rng = root.fork(`day-${n}`)
    const day = idea(rng)
    const lap = lapLength(shakedownRig(day))
    const whole = lap * SHAKEDOWN.maxLaps * 0.995
    const handed = drive(day, handedTruck(day))
    if (handed >= whole) { why.lasted++; continue }
    if (handed < 2 * lap) { why.early++; continue }
    const sorted = sortedTruck(day)
    const right = drive(day, sorted)
    if (right < handed * SORTED_GAIN) { why.faultCheap++; continue }
    const best = search(day, sorted, right, whole, rng)
    if (best < handed * BEST_GAIN) continue
    why.kept++
    appendFileSync(out, `${JSON.stringify({ n, ...day, handed: Math.round(handed), sorted: Math.round(right), best: Math.round(best) })}\n`)
    appendFileSync(`/tmp/shakedown-${part}.txt`, `${n} ${JSON.stringify(why)}\n`)
  }
})
