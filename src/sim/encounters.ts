/**
 * Rivals you can see on stage (Kelbo picked it, 29 November 2026): where on
 * a raid stage your truck met a rival on the road.
 *
 * Trucks start a stage `GRUDGE.startGap` apart, in the order of the
 * standings (`startOrder`). The rivals don't go through the ride sim
 * (`rivals.ts`): each has a time at each checkpoint and at the finish, and
 * maybe trouble on one leg. On the road a rival drives each leg at an even
 * speed, and its trouble is one stop at a seeded place on that leg
 * (`ENCOUNTER.troubleSpot`). Your own truck's place along the stage at each
 * moment comes from the sim (`StageRun.clock`).
 *
 * Where the two cross, one caught the other:
 *
 * - **pass:** you caught a truck that started ahead, and went by.
 * - **rub:** the same, but it ended in a door rub (a seeded chance, higher on
 *   Push, as before). A named driver remembers it (`grudges.ts`).
 * - **stopped:** you went by a truck stopped with its trouble (not one that
 *   took a wrong turn: that one's off on another road).
 * - **passedBy:** a truck that started behind caught you and went by (only
 *   while you were driving: a truck going by while you're stopped at the
 *   roadside isn't shown).
 *
 * Each rival counts once for each kind on a stage. Pure and seeded: no DOM,
 * no clock. Only type imports from the raid, so the raid can use this.
 */
import { ENCOUNTER } from '../data/rivalShow'
import { GRUDGE } from '../data/grudges'
import { RAIDS, type PaceId, type RivalTrouble } from '../data/raids'
import { startOrder } from './grudges'
import type { Leg, RaidState, StageRun } from './raid'
import type { RivalStage } from './rivals'
import { hashString, Rng } from './rng'

export type EncounterKind = 'pass' | 'rub' | 'stopped' | 'passedBy'

export interface Encounter {
  /** The rival's entry id. */
  id: string
  kind: EncounterKind
  /** Where it happened: metres from the start of the stage. */
  at: number
  /** When: seconds on your stage clock. */
  time: number
  /** The leg it happened on (0 to 2). */
  leg: number
  /** For a stopped truck: what stopped it. */
  trouble?: RivalTrouble
}

/** What `stageEncounters` reads from a stage being driven. */
export type EncounterRun = Pick<StageRun, 'stage' | 'legs' | 'clock' | 'rivals' | 'paces'>

/** A rival on the road: where it is (m from the start) `tau` seconds after it started, and whether it's stopped there. */
interface Track {
  at(tau: number): number
  stopped(tau: number): boolean
}

/** The roads' seed for this running of the raid (the same as `raidSeed`, without importing the raid). */
function seedOf(state: RaidState): number {
  return state.entry.seed ?? RAIDS[state.entry.raid].seed
}

/** A rival's run as a place on the road at each moment: each leg at an even speed, its trouble a stop part-way along. */
export function rivalTrack(r: RivalStage, legs: readonly Leg[], spot: number): Track {
  const end = legs[legs.length - 1]?.to ?? 0
  const pieces: { t0: number; t1: number; d0: number; d1: number }[] = []
  let t = 0
  legs.forEach((leg, i) => {
    const split = r.splits[i] ?? t
    const lost = r.trouble && r.trouble.leg === i ? r.trouble.lost : 0
    const drive = Math.max(1e-6, split - t - lost)
    if (lost > 0) {
      // Drive to the spot, stop, then drive the rest of the leg.
      const d = leg.from + (leg.to - leg.from) * spot
      const tAt = t + drive * spot
      pieces.push({ t0: t, t1: tAt, d0: leg.from, d1: d })
      pieces.push({ t0: tAt, t1: tAt + lost, d0: d, d1: d })
      pieces.push({ t0: tAt + lost, t1: split, d0: d, d1: leg.to })
    } else {
      pieces.push({ t0: t, t1: split, d0: leg.from, d1: leg.to })
    }
    t = split
  })
  const find = (tau: number) => pieces.find((p) => tau < p.t1) ?? null
  return {
    at(tau) {
      // Not away yet: still behind the line.
      if (tau < 0) return -ENCOUNTER.level * 2
      const p = find(tau)
      if (!p) return end
      const span = p.t1 - p.t0
      return span > 0 ? p.d0 + ((p.d1 - p.d0) * (tau - p.t0)) / span : p.d1
    },
    stopped(tau) {
      const p = find(tau)
      return !!p && p.d0 === p.d1 && tau >= p.t0
    },
  }
}

/** Your truck's place at `time` on your stage clock (m), from the sim's marks. Past the last mark it stays put. */
export function placeAt(clock: EncounterRun['clock'], time: number): number {
  const { at, time: ts } = clock
  if (time <= 0 || ts.length === 0) return 0
  let lo = 0
  let hi = ts.length - 1
  if (time >= ts[hi]!) return at[hi]!
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1
    if (ts[mid]! <= time) lo = mid
    else hi = mid
  }
  const t0 = ts[lo]!
  const t1 = ts[hi]!
  return t1 > t0 ? at[lo]! + ((at[hi]! - at[lo]!) * (time - t0)) / (t1 - t0) : at[hi]!
}

/** Is your truck moving at `time` (not stopped at the roadside)? */
function moving(clock: EncounterRun['clock'], time: number): boolean {
  return placeAt(clock, time + 1) > placeAt(clock, time - 1) + 0.5
}

function legAt(legs: readonly Leg[], at: number): number {
  const k = legs.findIndex((l) => at < l.to)
  return k < 0 ? legs.length - 1 : k
}

/** Where on its leg a rival's trouble stops it (share of the leg): the same every time for the same raid. */
function troubleSpot(state: RaidState, stage: number, id: string): number {
  const [a, b] = ENCOUNTER.troubleSpot
  return new Rng(hashString(`${seedOf(state)}:${stage}:${id}:spot`)).range(a, b)
}

/**
 * Every meeting on the road so far on this stage (as far as your truck's
 * clock goes), in the order they happened. `run` is the stage being
 * driven, or a finished one's parts.
 */
export function stageEncounters(state: RaidState, run: EncounterRun): Encounter[] {
  const order = startOrder(state, run.stage, run.rivals.map((r) => r.id))
  const youAt = order.indexOf('you')
  const clock = run.clock
  const end = clock.time[clock.time.length - 1] ?? 0
  const seed = state.entry.seed ?? 0
  const out: Encounter[] = []
  for (const r of run.rivals) {
    const j = order.indexOf(r.id)
    // Seconds this rival started before you (below 0: after you).
    const ahead = (youAt - j) * GRUDGE.startGap
    const track = rivalTrack(r, run.legs, troubleSpot(state, run.stage, r.id))
    // Your lead on the road: above 0, you're further along.
    const lead = (time: number) => placeAt(clock, time) - track.at(time + ahead)
    const side = (time: number) => {
      const d = lead(time)
      return d > ENCOUNTER.level ? 1 : d < -ENCOUNTER.level ? -1 : 0
    }
    const seen = new Set<EncounterKind>()
    // After a crossing, a quick swap back is just running together, not a new pass.
    let settledAt = -Infinity
    let prevTime = 0
    let prev = side(0)
    for (let time = ENCOUNTER.step; prevTime < end; time += ENCOUNTER.step) {
      const tNow = Math.min(time, end)
      const now = side(tNow)
      if (now !== 0 && prev !== 0 && now !== prev && tNow - settledAt < ENCOUNTER.settle) {
        // Still side by side after the last swap: the order just stays as it was.
        prev = now
      } else if (now !== 0 && prev !== 0 && now !== prev) {
        // Find the crossing to the second.
        let a = prevTime
        let b = tNow
        while (b - a > 1) {
          const m = (a + b) / 2
          if (Math.sign(lead(m)) === prev) a = m
          else b = m
        }
        const at = placeAt(clock, b)
        const leg = legAt(run.legs, at)
        let kind: EncounterKind | null = null
        let trouble: RivalTrouble | undefined
        if (now > 0) {
          if (track.stopped(b + ahead) && r.trouble) {
            // A truck that took a wrong turn is off on another road: you never see it.
            kind = r.trouble.kind === 'lost' ? null : 'stopped'
            trouble = r.trouble.kind
          } else {
            const pace = (run.paces[leg] ?? 'steady') as PaceId
            kind = new Rng(hashString(`${seed}:${run.stage}:${r.id}:dust`)).chance(GRUDGE.bumpChance[pace]) ? 'rub' : 'pass'
            // A truck counts as caught once a stage, whether it ended in a rub or not.
            if (seen.has('pass') || seen.has('rub')) kind = null
          }
        } else if (moving(clock, b)) {
          kind = 'passedBy'
        }
        settledAt = b
        if (kind && !seen.has(kind)) {
          seen.add(kind)
          out.push({ id: r.id, kind, at, time: b, leg, ...(trouble ? { trouble } : {}) })
        }
      }
      if (now !== 0) prev = now
      prevTime = tNow
    }
  }
  return out.sort((a, b) => a.time - b.time)
}

/** The rivals you rubbed doors with on a stage: what the stage's record keeps (`StageRecord.rubs`). */
export function stageRubs(state: RaidState, run: EncounterRun): string[] {
  return stageEncounters(state, run).filter((e) => e.kind === 'rub').map((e) => e.id)
}
