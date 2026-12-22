/**
 * Where each raid goes: the look of the country it crosses (idea 4 from the
 * 1 December scan; Kelbo picked it, 21 December 2026). Before this every
 * raid drove through the same boreal forest, summer or winter.
 *
 * A stage's look is put together from two halves:
 *
 * - a **country**, one per raid: its colours, its trees and ground cover, its
 *   sky, and what stands by the road. The Whole Damn Country drives through
 *   all the summer ones, end to end, from the southern woods to the tundra.
 * - a **setting**, from the stage's own tag in the roadbook: logging roads
 *   have stumps and log decks, the old burn has black trunks, the mine roads
 *   have spoil heaps and a headframe, an ice road crosses a lake.
 *
 * So two raids that both drive "the old burn" still look like two places.
 * The four one-day events have grounds of their own (`EVENT_GROUND`), made the
 * same way. Only the show lives here: none of it reaches the sim. The test
 * track keeps its own look, `HOME`. The pieces come from two Blender kits
 * (`make-scenery.py` and `make-raidside.py` in `scripts/blender/`).
 */
import type { ContestId } from './contests'
import { CROWDS, type Crowd } from './crowd'
import type { RaidId } from './raids'
import { RAIDS } from './raids'
import { SUMMER, WINTER, type LAND_COLOUR, type Scatter } from './scenery'

/** One thing in a group: the piece, how far along the road and further out from it (m), its turn (radians) and its size. */
export type Prop = readonly [piece: string, along: number, out: number, turn?: number, size?: number]

/** Something that stands back from the road on the right, once every so often: a farmyard, a log deck, a row of ice huts. */
export interface Stand {
  /** One of these groups each time, picked by where it is. A group's first piece stands on the spot. */
  groups: readonly (readonly Prop[])[]
  /** About how often (m along the road). */
  every: number
  /** Exactly here instead, metres past the start of an event's lap: the grandstand faces the jump. */
  at?: number
  /** From how far to how far from the road's centre (m). */
  near: number
  far: number
  /** Room it needs: no trees or rocks this near (m). */
  clear: number
  /** Only out on a frozen lake. Without it, only on dry land. */
  ice?: boolean
}

/** A fence, a wall or a snowbank along the right of the road, in lengths. */
export interface Line {
  piece: string
  /** Metres from the road's centre. */
  out: number
  /** One length of it, if not `ROADSIDE.lineLength` (m). */
  length?: number
  /** How much of the road has it, 0 to 1. */
  share: number
  ice?: boolean
}

/** The shape of the land. Every number is a multiple of the test track's; 1 is the same. */
export interface Shape {
  /** How fast the right side climbs into hills. */
  hills: number
  /** How lumpy it is. */
  roll: number
  /** How much of the left is lake: 0 none, 1 as on the test track, 2 a lot. */
  lakes: number
  /** Ponds on the right as well. */
  ponds: boolean
  /** A long bank beside the road on the right: an esker (`ridge`) or a pit wall (`step`). Metres from the seam, high, and wide. */
  bank: { kind: 'ridge' | 'step'; at: number; high: number; width: number } | null
}

/** A clear day's sky. Weather and night take over from it, as everywhere. */
export interface PlaceSky {
  /** The haze on the horizon, and the colour overhead. */
  haze: number
  zenith: number
  /** The sun: round from the way the truck drives towards the cameras' side (degrees), up from the horizon (degrees), its colour and strength. */
  sun: { turn: number; lift: number; colour: number; power: number }
  /** The soft light from the sky: its strength, and the colour that comes back up off the ground. */
  sky: number
  bounce: number
  /** The three rings of far hills, nearest first, and their height (1 is the test track's). */
  ridges: readonly [number, number, number]
  ridgeHeight: number
}

export interface Place {
  id: string
  /** Shifts where its landmarks and crowds stand, so two places never have them at the same spots. */
  seed: number
  winter: boolean
  /** Land colours that differ from `LAND_COLOUR`. */
  colours: Partial<Record<keyof typeof LAND_COLOUR, number>>
  /** The road's own colour is multiplied by this (white changes nothing). */
  road: number
  /** Frost on the ground in patches, 0 to 1. */
  frost: number
  shape: Shape
  /** How far the forest spreads: 0 is the test track's, up to about 0.4 for unbroken forest, down to -0.4 for hardly a tree. */
  forest: number
  layers: readonly Scatter[]
  stands: readonly Stand[]
  lines: readonly Line[]
  /** Power poles: never, in stretches, or all the way. */
  poles: 'none' | 'some' | 'all'
  /** A stone bothy and a cairn now and then, as on the test track. */
  bothies: boolean
  /** Who comes to watch (`src/data/crowd.ts`), or null for nobody. */
  crowd: Crowd | null
  /** Null keeps the test track's sky. */
  sky: PlaceSky | null
}

// ── Building the tables ──

type Pick = readonly (readonly [string, number])[]

/** The forest's five bands (the first five rows of `SUMMER`), from the trees a country has. */
function woods(edge: Pick, deep: Pick, far: Pick, left: Pick = deep, chance = 1): Scatter[] {
  const pieces = [edge, deep, far, left, far]
  return SUMMER.slice(0, pieces.length).map((band, i) => ({ ...band, pieces: pieces[i]!, chance: band.chance * chance, chanceFar: band.chanceFar * chance }))
}

/** Low grass on both verges and out over the open ground. The only cover allowed on the cameras' side. */
function grass(verge: Pick, open: Pick = verge, chance = 1): Scatter[] {
  return [
    { pieces: verge, side: 'both', near: 3.9, far: 8, cell: 1.5, chance: 0.5 * chance, chanceFar: 0.45 * chance, scale: [0.8, 1.4] },
    { pieces: open, side: 'both', near: 8, far: 26, cell: 2.8, chance: 0.45 * chance, chanceFar: 0.34 * chance, scale: [0.8, 1.5] },
  ]
}

/** Flowers and bushes on the far verge, where they can't hide a wheel. */
const farVerge = (pieces: Pick, chance = 0.28): Scatter => ({ pieces, side: 'right', near: 4.4, far: 9.5, cell: 2.4, chance, chanceFar: chance, scale: [0.8, 1.4] })
/** Bushes and rocks out in the open. */
const bushes = (pieces: Pick, chance = 0.3): Scatter => ({ pieces, side: 'both', near: 8, far: 32, cell: 3.4, chance, chanceFar: chance * 0.75, scale: [0.8, 1.6], tall: true })
const lumpsOf = (pieces: Pick, chance = 0.22): Scatter => ({ pieces, side: 'both', near: 7.5, far: 45, cell: 7, chance, chanceFar: chance * 0.8, scale: [0.8, 1.5], tall: true })
const shore = (pieces: Pick, chance = 0.6): Scatter => ({ pieces, side: 'left', near: 14, far: 60, cell: 2.4, chance, chanceFar: chance, scale: [0.9, 1.5], open: true, tall: true })
/** Bare granite, metres across: well back, and big. */
const domes = (pieces: Pick, chance: number): Scatter => ({ pieces, side: 'both', near: 17, far: 90, cell: 15, chance, chanceFar: chance, scale: [0.8, 1.7], tall: true })
/** Out on the lake ice: wind-packed snow and, further off, heaved ice. */
const lakeTop = (ridges: number): Scatter[] => [
  { pieces: [['Sastrugi', 1]], side: 'both', near: 5, far: 40, cell: 4, chance: 0.34, chanceFar: 0.3, scale: [0.7, 1.5], ice: true },
  { pieces: [['Drift', 1]], side: 'right', near: 9, far: 70, cell: 12, chance: 0.3, chanceFar: 0.3, scale: [0.6, 1.2], ice: true, tall: true },
  { pieces: [['IceRidge', 1]], side: 'right', near: 16, far: 90, cell: 9, chance: ridges, chanceFar: ridges, scale: [0.8, 1.7], ice: true, tall: true },
]

const FLAT: Shape = { hills: 1, roll: 1, lakes: 1, ponds: false, bank: null }

// ── The countries ──

export type CountryId = 'southIce' | 'farIce' | 'muskeg' | 'pineland' | 'drylands' | 'southWoods' | 'fall' | 'barrens'

interface Country extends Omit<Place, 'id' | 'seed' | 'layers'> {
  trees: readonly Scatter[]
  cover: readonly Scatter[]
}

const LAKE_LOOK: readonly Line[] = [{ piece: 'SnowBank', out: 4.6, share: 0.75, ice: true }]

export const COUNTRIES: Readonly<Record<CountryId, Country>> = {
  // Cold Start 300: the southern lakes round Larchport, early in the winter. A low gold sun, cabins, a village of fishing huts.
  southIce: {
    winter: true,
    colours: { snow: 0xf3eeea, snowShade: 0xc3cbe0, ice: 0xb4c6d8 },
    road: 0xffffff,
    frost: 0,
    shape: { ...FLAT, hills: 0.7 },
    forest: 0.08,
    trees: woods([['Birch_Bare', 5], ['Spruce_Snow_B', 3]], [['Spruce_Snow_A', 5], ['Spruce_Snow_B', 4], ['Birch_Bare', 1]], [['Spruce_Snow_Far', 1]], [['Spruce_Snow_A', 3], ['Birch_Bare', 3]]),
    cover: [...lakeTop(0.05), lumpsOf([['Rock_B', 3], ['Drift', 3]], 0.16), shore([['Reeds', 1]], 0.4)],
    stands: [
      { groups: [
        [['IceHut_A', 0, 0, 0.2], ['IceHut_B', 7, 3, -0.4], ['Sled', -5, 1.5, 0.3]],
        [['IceHut_B', 0, 0, -0.2], ['IceHut_A', -6.5, 5, 0.5], ['Pickup', 7, 1, 0.4]],
        [['IceHut_A', 0, 0, 0], ['IceHut_B', 6, 1, 0.3], ['IceHut_A', 11, 6, -0.3], ['IceHut_B', -6, 5, 0.1]],
      ], every: 48, near: 11, far: 24, clear: 0, ice: true },
      { groups: [[['Cabin_Snow', 0, 0, 0.15]], [['Cabin_Snow', 0, 0, -0.25], ['Sled', 7, -4, 0.4]]], every: 230, near: 16, far: 24, clear: 9 },
    ],
    lines: LAKE_LOOK,
    poles: 'some',
    bothies: false,
    crowd: CROWDS.winter,
    sky: { haze: 0xf1dccd, zenith: 0x7b97c8, sun: { turn: 62, lift: 17, colour: 0xffd3a0, power: 3.3 }, sky: 1.75, bounce: 0xc4c6d8, ridges: [0x6a6f8e, 0x8186a6, 0x9c9fbd], ridgeHeight: 0.7 },
  },

  // Frozen Knuckle: late winter, far north. Hard blue light, wind-packed snow, thin trees that give out before the tundra.
  farIce: {
    winter: true,
    colours: { snow: 0xe4edf5, snowShade: 0xa9c1d8, ice: 0x8fb4cc },
    road: 0xf2f8ff,
    frost: 0,
    shape: { ...FLAT, hills: 0.8, roll: 1.2 },
    forest: -0.14,
    trees: woods([['Stunt_Snow', 5], ['Spruce_Snow_B', 2]], [['Spruce_Snow_B', 5], ['Snag', 2], ['Stunt_Snow', 2]], [['Spruce_Snow_Far', 1]], [['Spruce_Snow_B', 3], ['Stunt_Snow', 3]], 0.8),
    cover: [...lakeTop(0.24), lumpsOf([['Drift', 5], ['Boulder', 2], ['Rock_D', 2]], 0.42), bushes([['Sastrugi', 4], ['Rock_A', 1]], 0.24)],
    stands: [
      { groups: [[['IceRidge', 0, 0, 0.2, 1.8], ['IceRidge', 7, 1.5, -0.3, 1.5]], [['IceHut_B', 0, 0, 0.3], ['Sled', 5, 0, 0.8]]], every: 90, near: 13, far: 30, clear: 0, ice: true },
      { groups: [[['Cairn', 0, 0, 0, 1.7]], [['Outcrop_Snow', 0, 0, 0.4]]], every: 120, near: 12, far: 26, clear: 6 },
    ],
    lines: [...LAKE_LOOK, { piece: 'SnowFence', out: 9.6, share: 0.3 }],
    poles: 'none',
    bothies: false,
    crowd: CROWDS.farWinter,
    sky: { haze: 0xd3e3ef, zenith: 0x3f7fc4, sun: { turn: 50, lift: 27, colour: 0xf4f8ff, power: 3 }, sky: 1.5, bounce: 0xa3b8cf, ridges: [0x6d8aa6, 0x86a2bd, 0xa2b9ce], ridgeHeight: 0.6 },
  },

  // Blackfly Classic: early summer in the muskeg. Everything wet and very green: tamaracks, cotton grass, ponds on both sides.
  muskeg: {
    winter: false,
    colours: { grass: 0x74874a, moss: 0x556d3e, heath: 0x8a9058, forestFloor: 0x4c6238, sand: 0x6f6446, water: 0x54707a },
    road: 0xe4ddd2,
    frost: 0,
    shape: { ...FLAT, hills: 0.35, roll: 0.8, lakes: 1.7, ponds: true },
    forest: -0.02,
    trees: woods([['Tamarack', 5], ['Spruce_C', 3], ['Spruce_Young', 2]], [['Spruce_C', 5], ['Tamarack', 5], ['Snag', 1]], [['Tamarack_Far', 2], ['Spruce_Far', 2]], [['Spruce_C', 4], ['Tamarack', 4], ['Snag', 1]]),
    cover: [...grass([['Grass_B', 6], ['Grass_A', 1]]), farVerge([['Cotton', 5], ['Shrub_Lush', 2], ['Reeds', 2]], 0.42), bushes([['Shrub_Lush', 5], ['Cotton', 4]], 0.34),
      { pieces: [['Cotton', 1]], side: 'right', near: 9, far: 30, cell: 2.2, chance: 0.4, chanceFar: 0.25, scale: [1, 1.6] }, shore([['Reeds', 6], ['Cotton', 2]], 0.7)],
    stands: [{ groups: [[['Canoe', 0, 0, 0.3], ['Tent_B', 4.5, 2, -0.2]], [['Cabin', 0, 0, 0.2], ['Canoe', 7, -3, 0.2]]], every: 190, near: 13, far: 20, clear: 8 }],
    lines: [],
    poles: 'some',
    bothies: false,
    crowd: CROWDS.camping,
    sky: { haze: 0xdcebe6, zenith: 0x4f9ad8, sun: { turn: 51, lift: 50, colour: 0xfff6e2, power: 2.6 }, sky: 1.45, bounce: 0x7d8f58, ridges: [0x486a4c, 0x5e7f6e, 0x7c98a0], ridgeHeight: 0.6 },
  },

  // Washboard 800: jack pines on yellow sand, the logging country round Sawbuck.
  pineland: {
    winter: false,
    colours: { grass: 0xa1985f, moss: 0x7f8053, heath: 0x9a8a5e, forestFloor: 0x8b7a50, sand: 0xd2bd8c },
    road: 0xfff0d2,
    frost: 0,
    shape: { ...FLAT, lakes: 0.8 },
    forest: 0,
    trees: woods([['Jackpine_A', 6], ['Spruce_Young', 1], ['Birch_A', 1]], [['Jackpine_A', 4], ['Jackpine_B', 6], ['Pine_A', 2], ['Snag', 0.5]], [['Jackpine_Far', 3], ['Spruce_Far', 1]]),
    cover: [...grass([['Grass_A', 5], ['Grass_Gold_B', 2]], [['Grass_A', 4], ['Heather', 1], ['Rock_C', 1]], 0.7), farVerge([['Fireweed', 2], ['Shrub_B', 3]], 0.16), lumpsOf([['Stump', 3], ['Log', 2], ['Rock_B', 1]]), shore([['Reeds', 1]], 0.4)],
    stands: [],
    lines: [],
    poles: 'some',
    bothies: false,
    crowd: CROWDS.summer,
    sky: { haze: 0xe6e3d6, zenith: 0x68a0d6, sun: { turn: 51, lift: 46, colour: 0xfff0d6, power: 2.7 }, sky: 1.35, bounce: 0xa08c5c, ridges: [0x556048, 0x66766a, 0x7c8c92], ridgeHeight: 0.85 },
  },

  // Dust Supper: the dry middle of the country. Gold grass, fences, grain bins, a wind pump, a sky full of dust.
  drylands: {
    winter: false,
    colours: { grass: 0xc6aa62, moss: 0xad9552, heath: 0xb99c66, forestFloor: 0xa3904f, sand: 0xc9b184, water: 0x8f9b96 },
    road: 0xffe6c4,
    frost: 0,
    shape: { ...FLAT, hills: 0.22, roll: 0.7, lakes: 0.35 },
    forest: -0.2,
    trees: woods([['Poplar', 4], ['Shrub_A', 3]], [['Poplar', 1]], [['Poplar_Far', 1]], [['Poplar', 3], ['Shrub_A', 2]], 0.6),
    cover: [...grass([['Grass_Gold_A', 5], ['Grass_Gold_B', 4]], [['Grass_Gold_A', 5], ['Grass_Gold_B', 3]], 1.05), bushes([['Shrub_B', 1], ['Rock_A', 1]], 0.07),
      { pieces: [['Bale', 1]], side: 'both', near: 15, far: 75, cell: 13, chance: 0.42, chanceFar: 0.34, scale: [1, 1.3], tall: true }],
    stands: [{ groups: [
      [['Barn', 0, 0, 0.35], ['Windpump', -12, 2], ['GrainBin', 14, 4, 0.1]],
      [['GrainBin', 0, 0, 0.2], ['Pickup', -8, -6, 0.3]],
      [['Windpump', 0, 0, 0.4], ['Bale', 5, 2, 0.2], ['Bale', 6.6, 2.6, 0.5]],
    ], every: 95, near: 19, far: 34, clear: 13 }],
    lines: [{ piece: 'Fence', out: 8.6, share: 0.85 }],
    poles: 'all',
    bothies: false,
    crowd: CROWDS.supper,
    sky: { haze: 0xefdcb8, zenith: 0x84a9c8, sun: { turn: 51, lift: 56, colour: 0xffeccb, power: 3 }, sky: 1.3, bounce: 0xb8995c, ridges: [0xa3895c, 0xad9a78, 0xb5aa96], ridgeHeight: 0.38 },
  },

  // The south, where the Whole Damn Country starts: tall birches and hay.
  southWoods: {
    winter: false,
    colours: { grass: 0x8b9a58, moss: 0x6b7d48, heath: 0x92935c, forestFloor: 0x65703f },
    road: 0xffffff,
    frost: 0,
    shape: { ...FLAT, hills: 0.6 },
    forest: 0.05,
    trees: woods([['Birch_A', 4], ['Birch_B', 4], ['Birch_C', 1]], [['Birch_B', 5], ['Birch_A', 3], ['Spruce_A', 2]], [['Poplar_Far', 3], ['Spruce_Far', 1]], [['Birch_A', 3], ['Birch_C', 1]]),
    cover: [...grass([['Grass_A', 4], ['Grass_B', 4]]), farVerge([['Fireweed', 5], ['Shrub_Lush', 1]], 0.34), bushes([['Shrub_A', 3], ['Rock_A', 1]], 0.2), shore([['Reeds', 1]])],
    stands: [{ groups: [[['Barn', 0, 0, 0.3], ['Bale', 9, -3, 0.3], ['Bale', 11, -2, 0.6]], [['Bothy', 0, 0, Math.PI]]], every: 210, near: 18, far: 26, clear: 11 }],
    lines: [{ piece: 'Wall', out: 8.2, share: 0.3 }, { piece: 'Fence', out: 8.6, share: 0.4 }],
    poles: 'some',
    bothies: false,
    crowd: CROWDS.summer,
    sky: null,
  },

  // Polar Night Raid: the last of the season. Gold birch and larch, red ground, frost, and a sun that hardly gets up.
  fall: {
    winter: false,
    colours: { grass: 0x9a8049, moss: 0x7a5f3c, heath: 0x8d4635, forestFloor: 0x8c6531, water: 0x5c6f8c },
    road: 0xe8e0e0,
    frost: 0.55,
    shape: { ...FLAT },
    forest: 0.02,
    trees: woods([['Birch_Gold', 5], ['Tamarack_Gold', 4], ['Birch_Bare', 1], ['Spruce_Young', 1]], [['Tamarack_Gold', 4], ['Spruce_A', 3], ['Birch_Gold', 3], ['Spruce_D', 2]], [['Birch_Gold_Far', 2], ['Tamarack_Far_Gold', 1], ['Spruce_Far', 3]]),
    cover: [...grass([['Grass_Gold_B', 5], ['Grass_A', 2]], [['Grass_Gold_B', 3], ['Heather', 2], ['Rock_C', 1]], 0.8), farVerge([['Shrub_Red', 1]], 0.3), bushes([['Shrub_Red', 5], ['Rock_A', 1]], 0.34), lumpsOf([['Rock_B', 2], ['Log', 1]], 0.14), shore([['Reeds', 1]], 0.4)],
    stands: [{ groups: [[['Cabin', 0, 0, 0.2]], [['Campfire', 0, 0], ['Tent_A', 3.6, 1.6, -0.4], ['Tent_B', -3.4, 2, 0.4]]], every: 150, near: 14, far: 19, clear: 8 }],
    lines: [],
    poles: 'some',
    bothies: false,
    crowd: CROWDS.camping,
    sky: { haze: 0xecc3a4, zenith: 0x566fa6, sun: { turn: 64, lift: 15, colour: 0xffb877, power: 3.3 }, sky: 1.45, bounce: 0x8a6c62, ridges: [0x6b5668, 0x826f8a, 0x9d8ba6], ridgeHeight: 1 },
  },

  // The far end of the country: open tundra on the way to Ptarmigan Point, red and brown, with nothing taller than a boulder.
  barrens: {
    winter: false,
    colours: { grass: 0x99854f, moss: 0x7f6e48, heath: 0x94513a, forestFloor: 0x7f6e48, water: 0x4f6c8a, sand: 0xa49a86 },
    road: 0xe2dfdc,
    frost: 0.12,
    shape: { ...FLAT, hills: 0.5, roll: 1.35, lakes: 1.6, ponds: true },
    forest: -0.4,
    trees: [],
    cover: [...grass([['Grass_Gold_B', 4], ['Grass_A', 2]], [['Grass_Gold_B', 3], ['Heather', 4], ['Rock_C', 3]], 0.75), farVerge([['Cotton', 3], ['Shrub_Red', 3]], 0.2), bushes([['Shrub_Red', 3], ['Rock_A', 3], ['Stunt', 1]], 0.24), lumpsOf([['Boulder', 3], ['Rock_D', 3], ['Rock_B', 2]], 0.4), domes([['Outcrop_B', 1]], 0.12), shore([['Cotton', 1]], 0.4)],
    stands: [{ groups: [[['Cairn', 0, 0, 0, 1.8]], [['Outcrop_A', 0, 0, 0.3], ['Cairn', 0, -6.5, 1, 1.3]]], every: 110, near: 13, far: 24, clear: 7 }],
    lines: [],
    poles: 'none',
    bothies: false,
    crowd: CROWDS.farSummer,
    sky: { haze: 0xdde3e6, zenith: 0x5d8cc0, sun: { turn: 60, lift: 24, colour: 0xffe7c4, power: 2.8 }, sky: 1.35, bounce: 0x8c7a60, ridges: [0x6e6a68, 0x84868c, 0x9aa2ae], ridgeHeight: 0.55 },
  },
}

// ── The settings ──

interface Setting {
  colours?: Place['colours']
  shape?: Partial<Shape>
  /** Added to the country's `forest`. */
  forest?: number
  /** Trees in place of the country's own. */
  trees?: readonly Scatter[]
  cover?: readonly Scatter[]
  stands?: readonly Stand[]
  /** Leave out the country's own farms, cabins and fences. */
  empty?: boolean
  lines?: readonly Line[]
  /** In place of the country's. */
  crowd?: Crowd
  frost?: number
}

/** By the stage's tag in `src/data/raids.ts`. A tag with nothing here is the country as it is. */
export const SETTINGS: Readonly<Partial<Record<string, Setting>>> = {
  'stage.loggingRoads': {
    forest: -0.14,
    cover: [{ pieces: [['Stump', 6], ['Log', 1], ['Slash', 1.4]], side: 'both', near: 9, far: 42, cell: 4.4, chance: 0.4, chanceFar: 0.3, scale: [0.9, 1.4], tall: true }],
    stands: [{ groups: [[['LogDeck', 0, 0, 0.05], ['LogDeck', 9, 1, -0.08]], [['LogDeck', 0, 0, 0], ['Slash', -7, 0, 0, 1.8], ['Pickup', 8, -2, 0.2]]], every: 75, near: 13, far: 17, clear: 9 }],
  },
  'stage.rockCountry': {
    forest: -0.08,
    shape: { hills: 1.5, roll: 1.5 },
    cover: [domes([['Outcrop_A', 3], ['Outcrop_B', 3]], 0.55), lumpsOf([['Boulder', 3], ['Rock_D', 3], ['Rock_B', 2]], 0.5)],
    empty: true,
  },
  'stage.oldBurn': {
    colours: { grass: 0x6e6748, moss: 0x4b483a, heath: 0x5b4a40, forestFloor: 0x35312e },
    trees: woods([['Burnt_B', 4], ['Burnt_A', 3]], [['Burnt_A', 5], ['Burnt_B', 3]], [['Burnt_Far', 1]], [['Burnt_A', 3], ['Burnt_B', 2]]),
    forest: 0.3,
    // Fireweed is the first thing back after a fire.
    cover: [{ pieces: [['Fireweed', 1]], side: 'right', near: 4.6, far: 24, cell: 2.5, chance: 0.5, chanceFar: 0.3, scale: [0.9, 1.5] }, lumpsOf([['Log', 2], ['Stump', 1]], 0.2)],
    empty: true,
  },
  'stage.eskers': { shape: { bank: { kind: 'ridge', at: 24, high: 9, width: 17 } }, forest: -0.05 },
  'stage.haulRoads': {
    forest: -0.12,
    shape: { bank: { kind: 'step', at: 30, high: 7, width: 9 } },
    stands: [{ groups: [[['HaulTruck', 0, 0, 0.12]], [['GravelPile', 0, 0, 0, 1.4], ['Digger', 8, 0, 2.6]], [['Conveyor', 0, 1]], [['HaulTruck', 0, 0, Math.PI], ['GravelPile', 11, 2, 1, 1.2]]], every: 65, near: 14, far: 18, clear: 9 }],
  },
  'stage.minesRoad': {
    forest: -0.18,
    colours: { sand: 0x9c8a68 },
    cover: [lumpsOf([['Rock_B', 2], ['Rock_D', 2]], 0.3)],
    stands: [
      { groups: [[['Headframe', 0, 0, 0.25], ['SpoilHeap', 17, 3, 0]], [['SpoilHeap', 0, 0, 1], ['SpoilHeap', 14, 6, 2, 1.25]], [['SpoilHeap', 0, 0, 2, 1.1], ['HaulTruck', -13, -7, 0.3]]], every: 80, near: 23, far: 32, clear: 14 },
    ],
    empty: true,
  },
  'stage.longGravel': { forest: -0.12, shape: { hills: 0.45, roll: 0.7 } },
  'stage.bigLake': { shape: { hills: 0.5 } },
  // Past the last trees: snow, stone and wind.
  'stage.tundra': { trees: [], shape: { hills: 0.55, roll: 1.5 }, cover: [lumpsOf([['Boulder', 2], ['Drift', 4]], 0.4), domes([['Outcrop_Snow', 1]], 0.16), farVerge([['Sastrugi', 1]], 0.3)] },
}

// ── Which raid goes where ──

/** Each raid's country. The Whole Damn Country has one a stage, south to north. */
export const RAID_COUNTRY: Readonly<Record<RaidId, CountryId | readonly CountryId[]>> = {
  winterSprint: 'southIce',
  winterRaid: 'farIce',
  summerSprint: 'muskeg',
  summerRaid: 'pineland',
  midsummerSprint: 'pineland',
  nationalRaid: 'drylands',
  autumnRaid: 'fall',
  longOne: [
    'southWoods', 'southWoods', 'pineland', 'pineland', 'pineland', 'drylands', 'drylands',
    'drylands', 'muskeg', 'muskeg', 'fall', 'fall', 'barrens', 'barrens',
  ],
}

/** The test track's own look: Birchland's boreal forest, as it always was. */
export const HOME: Place = {
  id: 'home', seed: 0, winter: false, colours: {}, road: 0xffffff, frost: 0, shape: FLAT, forest: 0, layers: SUMMER, stands: [],
  lines: [{ piece: 'Wall', out: 8.2, share: 0.4 }], poles: 'some', bothies: true, crowd: null, sky: null,
}
/** The same under snow. */
export const HOME_WINTER: Place = { ...HOME, id: 'homeWinter', winter: true, layers: WINTER }

const made = new Map<string, Place>()

/** Put a country and a setting together (once each: the same `id` always gives the same object). */
function build(id: string, country: CountryId, s: Setting): Place {
  let place = made.get(id)
  if (!place) {
    const { trees, cover, ...c } = COUNTRIES[country]
    place = {
      ...c,
      id,
      seed: [...id].reduce((sum, ch, i) => sum + ch.charCodeAt(0) * (i + 1), 0) % 997,
      colours: { ...c.colours, ...s.colours },
      shape: { ...c.shape, ...s.shape },
      forest: c.forest + (s.forest ?? 0),
      frost: s.frost ?? c.frost,
      // A country with no trees has none to burn or cut.
      layers: [...(trees.length ? s.trees ?? trees : trees), ...cover, ...(s.cover ?? [])],
      stands: [...(s.stands ?? []), ...(s.empty ? [] : c.stands)],
      lines: [...(s.lines ?? []), ...(s.empty ? c.lines.filter((l) => l.ice) : c.lines)],
      crowd: s.crowd ?? c.crowd,
    }
    made.set(id, place)
  }
  return place
}

/** The look of a stage with this tag in this country. */
export function placeOf(country: CountryId, tag: string): Place {
  return build(`${country}/${tag}`, country, SETTINGS[tag] ?? {})
}

/** The look of one stage of a raid. */
export function raidPlace(raid: RaidId, stage: number): Place {
  const country = RAID_COUNTRY[raid]
  const id = typeof country === 'string' ? country : country[Math.min(stage, country.length - 1)]!
  return placeOf(id, RAIDS[raid].stages[stage]?.tag ?? '')
}

// ── The one-day events ──

/** Each event's own ground: a country, and what the day has brought to it. */
export const EVENT_GROUND: Readonly<Record<ContestId, { country: CountryId } & Setting>> = {
  // Tailings Hill Climb: grey waste rock at the old Gritstone mine, the headframe over it.
  hillClimb: {
    country: 'pineland',
    empty: true,
    crowd: CROWDS.event,
    colours: { grass: 0x9c927c, moss: 0x857f70, heath: 0x9a8468, forestFloor: 0x7d7564, sand: 0xb8ab94 },
    shape: { hills: 1.5, roll: 1.3, lakes: 0 },
    forest: -0.2,
    cover: [lumpsOf([['Rock_B', 2], ['Rock_D', 3], ['Boulder', 1]], 0.4)],
    stands: [
      { groups: [[['Headframe', 0, 0, 0.25], ['SpoilHeap', 17, 3, 0]], [['SpoilHeap', 0, 0, 1], ['SpoilHeap', 14, 6, 2, 1.25]], [['SpoilHeap', 0, 0, 2, 1.2], ['HaulTruck', -14, -5, 0.3]]], every: 62, near: 24, far: 32, clear: 14 },
    ],
  },
  // The Rattle Mile: dead straight and dead flat, with the whole farm country come to see how fast.
  speedTrial: {
    country: 'drylands',
    crowd: { ...CROWDS.event, camps: CROWDS.supper.camps },
    shape: { hills: 0.08, roll: 0.45, lakes: 0 },
  },
  // Sawbuck Fall Fair Jump-Off: the grandstand faces the jump, the midway behind it.
  jumpOff: {
    country: 'fall',
    empty: true,
    crowd: { ...CROWDS.event, plain: 1, camps: [[['Booth', -1.8, 0, 0.05], ['Booth', 1.9, 0.2, -0.05]], [['Canopy', 0, 0, 0], ['Smoker', 2.6, 0, 0.2]]] },
    colours: { grass: 0x9c9654, moss: 0x858449, heath: 0xa58a50 },
    frost: 0,
    shape: { hills: 0.35, roll: 0.5, lakes: 0 },
    forest: -0.12,
    lines: [{ piece: 'Bunting', out: 7.6, length: 8, share: 1 }],
    stands: [
      { groups: [[['Grandstand', 0, 0, 0]]], every: 0, at: 112, near: 13.5, far: 13.5, clear: 9 },
      { groups: [[['FerrisWheel', 0, 0, 0]]], every: 0, at: 140, near: 27, far: 27, clear: 9 },
      { groups: [[['FairTent', 0, 0, 0.1], ['Booth', 9, -4, 0]]], every: 0, at: 78, near: 21, far: 21, clear: 8 },
      { groups: [[['FairTent', 0, 0, -0.15], ['Pickup', -10, -2, 0.2], ['Wagon', -16, -1, 0.1]]], every: 0, at: 176, near: 20, far: 20, clear: 9 },
    ],
  },
  // Gravel Pit Derby: down in the pit, its wall behind, the plant shut for the day.
  shortCourse: {
    country: 'pineland',
    empty: true,
    crowd: CROWDS.event,
    colours: { grass: 0xb5a578, moss: 0x9c9066, heath: 0xb09a6c, forestFloor: 0x9a8a62 },
    shape: { bank: { kind: 'step', at: 34, high: 11, width: 9 }, lakes: 0, roll: 0.7, hills: 0.7 },
    forest: -0.16,
    stands: [
      { groups: [[['GravelPile', 0, 0, 0, 1.5], ['Digger', 9, 0, 2.6]], [['Conveyor', 0, 1]], [['HaulTruck', 0, 0, 0.12]], [['Grandstand', 0, -1]], [['GravelPile', 0, 0, 2, 1.7], ['GravelPile', 10, 3, 1, 1.2]]], every: 58, near: 15, far: 19, clear: 9 },
    ],
  },
}

/** The look of a one-day event. */
export function eventPlace(id: ContestId): Place {
  const { country, ...setting } = EVENT_GROUND[id]
  return build(`event/${id}`, country, setting)
}
