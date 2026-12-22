/**
 * The people at the roadside of a raid (idea 5 from the 1 December scan;
 * Kelbo picked it, 21 December 2026): marshals, spectators behind their
 * tape, and what they came in and brought along.
 *
 * Everyone stands well back on the far side of the road, behind the tape:
 * nobody gets hurt in this game. They gather where the road is worth
 * watching (washboard, whoops, rocks, ice heaves) and turn to follow the
 * truck. Only the show lives here; the pieces are in
 * `scripts/blender/make-raidside.py`.
 */
import type { Prop } from './places'

export interface Crowd {
  /** How many of the spots have people at them: on rough ground, and on plain road (0 to 1). */
  rough: number
  plain: number
  /** Who comes: pieces that turn to watch the truck. */
  people: readonly string[]
  marshal: string
  /** What stands behind them, one group each time. `out` is metres back from the tape. */
  camps: readonly (readonly Prop[])[]
}

export const CROWD = {
  /** A place people could stand about this often (m). */
  every: 44,
  /** The tape, from the road's centre (m). Nobody stands nearer than this. */
  tape: 8.4,
  /** One length of tape, and how many a spot has (m). */
  tapeLength: 4,
  tapes: 2,
  /** The fewest and most people at a spot on rough ground; plain road gets about half. */
  people: [3, 7],
  /** The rows they stand in: the first this far behind the tape, and how deep they go (m). */
  behind: 0.8,
  deep: 1.7,
  /** The camp stands this far behind the tape (m). */
  camp: 5.6,
  /** They follow the truck from this far off, and jump when it's this near (m). */
  watch: 45,
  jump: 16,
  /** How high the keenest jump (m), and how often (a second). */
  hop: 0.17,
  beat: 1.9,
} as const

const SUMMER_FANS = ['Fan_1', 'Fan_2', 'Fan_3', 'Fan_4', 'Fan_5', 'Fan_6']
const WINTER_FANS = ['Fan_Snow_1', 'Fan_Snow_2', 'Fan_Snow_3', 'Fan_Snow_4']

const pickup: readonly Prop[] = [['Pickup', 0, 0, 0.15], ['Chairs', 3.6, -1.6, 0.2]]
const wagon: readonly Prop[] = [['Wagon', 0, 0, Math.PI - 0.2], ['Canopy', 4.6, 0.4, 0]]
const camper: readonly Prop[] = [['Camper', 0, 0.4, 0.08], ['Chairs', 0.6, -2, -0.2]]
const cookout: readonly Prop[] = [['Canopy', 0, 0, 0], ['Smoker', 2.6, 0, 0.2]]
const tents: readonly Prop[] = [['Tent_A', -2, 0.4, 0.25], ['Tent_B', 2, 0.8, -0.3]]
const fire: readonly Prop[] = [['Campfire', 0, -1.4], ['Tent_B', 3.4, 0.6, -0.3], ['Pickup', -4.6, 0.6, 0.1]]
const table: readonly Prop[] = [['Supper', 0, 0, 0.06], ['Smoker', 5, 0.6, 0.2]]

const summer = { rough: 0.85, plain: 0.3, people: SUMMER_FANS, marshal: 'Marshal' } as const
const winter = { rough: 0.7, plain: 0.24, people: WINTER_FANS, marshal: 'Marshal_Snow' } as const

export const CROWDS = {
  summer: { ...summer, camps: [pickup, wagon, cookout, camper] },
  /** The long way in: people come for the weekend. */
  camping: { ...summer, camps: [tents, fire, camper, pickup] },
  /** The dinner the Dust Supper is named after, laid at the roadside whatever the wind does. */
  supper: { ...summer, plain: 0.36, camps: [table, wagon, table, pickup] },
  winter: { ...winter, camps: [[['Pickup', 0, 0, 0.1], ['Sled', 4.4, -0.6, 0.3]], [['Campfire', 0, -1.4], ['Sled', 3, 0, 0.6]], [['Canopy', 0, 0, 0], ['Sled', -3.4, 0.4, 0.2]]] },
  /** Few people live this far north. */
  farWinter: { ...winter, rough: 0.4, plain: 0.08, camps: [[['Sled', 0, 0, 0.3], ['Sled', 2.6, 0.8, 0.1]], [['Campfire', 0, -1.4], ['Tent_A', 3.2, 0.4, -0.3]]] },
  farSummer: { ...summer, rough: 0.45, plain: 0.1, camps: [tents, fire] },
  /** A one-day event: there's nowhere to stand that nobody's standing. */
  event: { ...summer, rough: 0.95, plain: 0.6, camps: [pickup, cookout, wagon, camper] },
} satisfies Record<string, Crowd>
