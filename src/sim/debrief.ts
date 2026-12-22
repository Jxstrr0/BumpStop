/**
 * The driver's debrief (Kelbo picked it, 22 December 2026): once a raid is
 * over, what stopped the truck, where, what it cost, and how the truck rode.
 * A contract truck is driven out of sight, so this is the only word the
 * garage gets on why it finished where it did. The fixes are worked out on
 * screen (`src/ui/debrief.ts`), where the report's fix list lives.
 */
import { DEBRIEF } from '../data/debrief'
import { RIDE_FEEL } from '../data/rideFeel'
import type { RaidGround, RaidStage } from '../data/raids'
import { buildTruck } from './build'
import { axleOf } from './condition'
import { groundsToCheck } from './paceCheck'
import { parTime, raidOf, standings, type RaidState, type Stop } from './raid'
import { rideFeel } from './rideFeel'

/** One cause of stops: the same thing going wrong at the same end of the truck. */
export interface Trouble {
  /** The first stop it caused. */
  first: Stop
  /** The stage of that stop (0 is the first), and the ground it was on. */
  stage: number
  ground: RaidGround
  count: number
  /** Seconds lost to all of them. */
  lost: number
}

export interface Debrief {
  stops: number
  /** Seconds lost to stops, all told. */
  lost: number
  /** Your place had none of those stops happened, if that's better than the one you got. */
  without: number | null
  /** The costliest causes, worst first. */
  troubles: Trouble[]
  /** The ground where the ride lost (or, if it lost none, won) the most against a stock truck. */
  ride: { ground: RaidGround; feel: number } | null
}

function groundAt(stage: RaidStage, metres: number): RaidGround {
  let end = 0
  for (const s of stage.segments) {
    end += s.km * 1000
    if (metres < end) return s.ground
  }
  return stage.segments.at(-1)!.ground
}

function rideNote(state: RaidState): Debrief['ride'] {
  const truck = buildTruck(state.entry.build)
  const driven = raidOf(state).stages.slice(0, state.results.length).flatMap((s) => s.segments).map((s) => ({ ground: s.ground, length: s.km * 1000 }))
  const notes = groundsToCheck(driven.map((s) => s.ground)).map((ground) => {
    const feel = rideFeel(truck, ground)
    // Seconds won (or lost, below 0) against the same stretch at the stock truck's speed.
    return { ground, feel, won: parTime(truck.build.cls, driven.filter((s) => s.ground === ground)) * (1 - 1 / feel) }
  }).filter((n) => Math.abs(n.won) >= DEBRIEF.rideSeconds && Math.abs(n.feel - 1) >= RIDE_FEEL.likeStock)
  notes.sort((a, b) => a.won - b.won)
  const pick = notes[0] && notes[0].won < 0 ? notes[0] : notes.at(-1)
  return pick ? { ground: pick.ground, feel: pick.feel } : null
}

/** What the driver has to say about the raid so far (or all of it, once it's done). */
export function debrief(state: RaidState): Debrief {
  const { stages } = raidOf(state)
  const troubles = new Map<string, Trouble>()
  let stops = 0
  let lost = 0
  let saved = 0
  state.results.forEach((rec, stage) => {
    for (const st of rec.stops) {
      stops++
      lost += st.lost
      // A stage towed in is timed by its closing time, whatever the stops cost.
      if (!rec.late) saved += st.lost
      const key = st.corner < 0 ? st.kind : `${st.kind}:${axleOf(st.corner)}`
      const old = troubles.get(key)
      if (old) {
        old.count++
        old.lost += st.lost
      } else troubles.set(key, { first: st, stage, ground: groundAt(stages[stage]!, st.at), count: 1, lost: st.lost })
    }
  })
  const table = standings(state)
  const place = table.findIndex((x) => x.who === 'you')
  const mine = table[place]!.time - saved
  const better = table.slice(0, place).filter((x) => x.time < mine).length
  return {
    stops,
    lost,
    without: better < place ? better + 1 : null,
    troubles: [...troubles.values()].sort((a, b) => b.lost - a.lost).slice(0, DEBRIEF.causes),
    ride: rideNote(state),
  }
}
