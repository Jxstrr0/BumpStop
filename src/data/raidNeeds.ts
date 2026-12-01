/**
 * What a raid asks for (Kelbo's playtest, 1 December 2026: "fit the part to
 * the scenario"). Each raid's roads are different: ice and snow, rock,
 * washboard that cooks the shocks, jumps, stages that run into the night,
 * marathon nights with no crew. The raid's card lists the parts that suit
 * it, ticks the ones the truck on the bench has, and jumps to the slot for
 * the rest (`src/sim/raidNeeds.ts` works it out, `src/ui/raidNeeds.ts`
 * draws it).
 *
 * Nothing here changes how a raid drives: the ride sim already rewards the
 * right part (studs grip on ice, guards stop rock hits, lamps let the driver
 * see the ruts, a bigger shock holds its heat). The card just says so before
 * the fees are paid.
 */
import type { SlotId } from './parts'
import type { StringKey } from './strings'

export type NeedId = 'studs' | 'gravelTires' | 'heat' | 'landings' | 'guards' | 'lamps' | 'dig' | 'lift' | 'spares'

export interface NeedSpec {
  id: NeedId
  /** The slot the card jumps to. */
  slot: SlotId
  /** What it asks for, short ("Studded tires"). */
  title: StringKey
  /** Why, with {km} or {n} for how much of it the raid has. */
  why: StringKey
}

/** The order the card lists them in. */
export const NEEDS: readonly NeedSpec[] = [
  { id: 'studs', slot: 'tires', title: 'need.studs', why: 'need.studsWhy' },
  { id: 'gravelTires', slot: 'tires', title: 'need.gravelTires', why: 'need.gravelTiresWhy' },
  { id: 'heat', slot: 'dampers', title: 'need.heat', why: 'need.heatWhy' },
  { id: 'landings', slot: 'bumpStops', title: 'need.landings', why: 'need.landingsWhy' },
  { id: 'guards', slot: 'protection', title: 'need.guards', why: 'need.guardsWhy' },
  { id: 'lift', slot: 'recovery', title: 'need.lift', why: 'need.liftWhy' },
  { id: 'dig', slot: 'recovery', title: 'need.dig', why: 'need.digWhy' },
  { id: 'lamps', slot: 'lightBar', title: 'need.lamps', why: 'need.lampsWhy' },
  { id: 'spares', slot: 'spares', title: 'need.spares', why: 'need.sparesWhy' },
]

/** When a raid has enough of something to ask for the part. */
export const NEED_RULES = {
  /** Kilometres of ice, snow and frost heaves before studs are asked for (every winter raid has far more). */
  studsKm: 20,
  /** Kilometres of washboard before a bigger shock is: skimming washboard is where the oil heats fastest. */
  heatKm: 40,
  /** A shock "bigger" than the stock monotube (heat 1): the remote-reservoir shocks (1.6) and up. */
  heatAtLeast: 1.5,
  /** Kilometres of jumps and whoops before tougher bump stops are asked for. */
  landingsKm: 12,
  /** Bump stops that take a bottoming better than plain rubber (strength 1): urethane and up. */
  bumpStopAtLeast: 1.2,
  /** Kilometres of rock before skid plates are asked for, and a jack for hang-ups. */
  rocksKm: 8,
  /** Kilometres of snow before traction boards are asked for (soft snow bogs a truck down). */
  snowKm: 40,
  /** Stages before a spares kit is asked for; a marathon night asks for the full kit. */
  sparesStages: 4,
  /** Spares that count as a full kit on a marathon night: two of each. */
  marathonSpares: 2,
} as const
