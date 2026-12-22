/**
 * Liveries (Kelbo picked them, 29 November 2026): your truck's paint, race
 * number and sponsor stickers, and the rival teams' own colours.
 *
 * Every number and colour for them lives here; `src/sim/livery.ts` turns a
 * garage's pick and its career into a `TruckPaint`, and
 * `src/render/livery.ts` draws it on the 3D truck.
 *
 * How the paint gets onto the truck: the Blender trucks bake their colours
 * into the mesh (the HD pass), so nothing in a model file says "this is the
 * body". But each class's body colour, trim colour, the magenta stripe and
 * the number boards are exact colours with a finish of their own, so the
 * game finds them on the body shell when a model loads (`MODEL_PAINT`) and
 * recolours just those, keeping the baked shading.
 */
import type { ClassId } from './classes'
import type { TeamId } from './career'
import type { StringKey } from './strings'

// ── The paint shop's colours ──

/** How a paint catches the light. */
export type PaintFinish = 'gloss' | 'satin' | 'matte' | 'metal'

/** Roughness and metalness for each finish (the same numbers as the Blender script's `FINISHES`). */
export const FINISH: Readonly<Record<PaintFinish, { rough: number; metal: number }>> = {
  gloss: { rough: 0.28, metal: 0 },
  satin: { rough: 0.5, metal: 0.15 },
  matte: { rough: 0.9, metal: 0 },
  metal: { rough: 0.36, metal: 0.9 },
}

export type PaintId =
  | 'birch' | 'sand' | 'mustard' | 'orange' | 'signal' | 'highlighter' | 'plum'
  | 'sky' | 'rally' | 'slate' | 'spruce' | 'rust' | 'silver' | 'graphite' | 'black'
  | 'llPurple' | 'llClay' | 'llLilac'

export interface Paint {
  id: PaintId
  /** As it looks on screen (sRGB). */
  hex: string
  finish: PaintFinish
  name: StringKey
  /** A Longlight Supporter colour (Kelbo picked it, 8 December 2026): on offer only to Supporters. */
  supporter?: true
}

/**
 * The colours on offer, light to dark, then the three Longlight Supporter
 * colours (the studio's purple, clay and lilac). A truck already wearing one
 * keeps it if its owner stops being a Supporter: looks only, never taken away. Birch, slate and graphite are the
 * trucks' own factory colours; highlighter is the game's magenta, the
 * stripe's colour from the factory.
 */
export const PAINTS: readonly Paint[] = [
  { id: 'birch', hex: '#ECE8DC', finish: 'gloss', name: 'paint.birch' },
  { id: 'sand', hex: '#CDB88E', finish: 'gloss', name: 'paint.sand' },
  { id: 'mustard', hex: '#E0A82E', finish: 'gloss', name: 'paint.mustard' },
  { id: 'orange', hex: '#E8642A', finish: 'gloss', name: 'paint.orange' },
  { id: 'signal', hex: '#C0262D', finish: 'gloss', name: 'paint.signal' },
  { id: 'highlighter', hex: '#FF4FB2', finish: 'gloss', name: 'paint.highlighter' },
  { id: 'plum', hex: '#6B2E5F', finish: 'gloss', name: 'paint.plum' },
  { id: 'sky', hex: '#6FB3EE', finish: 'gloss', name: 'paint.sky' },
  { id: 'rally', hex: '#1F65A8', finish: 'gloss', name: 'paint.rally' },
  { id: 'slate', hex: '#5A6E80', finish: 'gloss', name: 'paint.slate' },
  { id: 'spruce', hex: '#2F5D46', finish: 'gloss', name: 'paint.spruce' },
  { id: 'rust', hex: '#8A4B2A', finish: 'satin', name: 'paint.rust' },
  { id: 'silver', hex: '#A4A9AF', finish: 'metal', name: 'paint.silver' },
  { id: 'graphite', hex: '#2A2C31', finish: 'satin', name: 'paint.graphite' },
  { id: 'black', hex: '#1D1E20', finish: 'matte', name: 'paint.black' },
  { id: 'llPurple', hex: '#7B3FC4', finish: 'gloss', name: 'paint.llPurple', supporter: true },
  { id: 'llClay', hex: '#D97757', finish: 'gloss', name: 'paint.llClay', supporter: true },
  { id: 'llLilac', hex: '#B48CE8', finish: 'gloss', name: 'paint.llLilac', supporter: true },
]

/** The Longlight livery a Supporter can put on in one tap: purple body, birch trim, clay stripe. */
export const LONGLIGHT_LIVERY = { body: 'llPurple', trim: 'birch', stripe: 'llClay' } as const satisfies Record<'body' | 'trim' | 'stripe', PaintId>

/** The Longlight Supporter sticker's id in `Livery.peeled` (peel it off like any small sticker). */
export const SUPPORTER_STICKER = 'longlight'

export const PAINT_IDS: readonly PaintId[] = PAINTS.map((p) => p.id)

export function paintById(id: PaintId): Paint {
  return PAINTS.find((p) => p.id === id)!
}

// ── Your livery (saved with the garage) ──

/** A colour slot's pick: a paint, or the class's own factory colour. */
export type PaintPick = PaintId | 'factory'

export interface Livery {
  /** The body panels. */
  body: PaintPick
  /** Bumpers, arch flares, roll hoops, mirrors. */
  trim: PaintPick
  /** The stripe along the side. */
  stripe: PaintPick
  /** Your race number; null is the class's usual one (`DEFAULT_NUMBER`). */
  number: number | null
  /** Stickers you've peeled off (`StickerId`s); every other one you've earned goes on. */
  peeled: string[]
  /** The body you've picked for a class (its year, src/data/bodies.ts); left out for the factory's. */
  bodies: Partial<Record<ClassId, number>>
}

/** A garage that hasn't been to the paint shop: the trucks as they come from the factory. */
export const DEFAULT_LIVERY: Livery = { body: 'factory', trim: 'factory', stripe: 'factory', number: null, peeled: [], bodies: {} }

/** Race numbers you can pick. */
export const NUMBER_RANGE = { min: 1, max: 999 } as const

/**
 * Your number until you pick one. The field numbers by class (light 4x4s
 * under 100, side-by-sides in the 300s, heavy trucks in the 500s), and no
 * rival uses these.
 */
export const DEFAULT_NUMBER: Readonly<Record<ClassId, number>> = { light4x4: 14, sxs: 314, heavy: 514 }

// ── What the 3D truck is given ──

/** Everything the renderer needs to dress one truck: its body, colours, a number and the words on its stickers. */
export interface TruckPaint {
  /** Which of the class's bodies it wears (its year, src/data/bodies.ts). */
  bodyYear: number
  /** sRGB hex for each slot. */
  body: string
  bodyFinish: PaintFinish
  trim: string
  trimFinish: PaintFinish
  stripe: string
  stripeFinish: PaintFinish
  /** On the number boards; null leaves them blank. */
  number: number | null
  /** The big sticker along the side: your title sponsor, or a works team's name. */
  title: string | null
  /** The small stickers, in order. */
  stickers: readonly string[]
  /** The Longlight Supporter sticker goes on first among the small ones (`SUPPORTER_DECAL`). */
  supporter?: boolean
}

/**
 * The colours baked into each class's model, as `scripts/blender/make-trucks.py`
 * paints them (`TRUCKS` and `PALETTE` there): keep these in step. The game
 * finds a slot's corners by this colour and finish (`src/render/livery.ts`),
 * and they're the "factory" colours in the paint shop.
 */
export const MODEL_PAINT: Readonly<Record<ClassId, { body: string; trim: string }>> = {
  light4x4: { body: '#ECE8DC', trim: '#25272B' },
  heavy: { body: '#5A6E80', trim: '#ECE8DC' },
  sxs: { body: '#F4F1E8', trim: '#25272B' },
}

/** The same for every class: the stripe (`Magenta`) and the number boards (`Board`). */
export const MODEL_STRIPE = '#FF4FB2'
export const MODEL_BOARD = '#FBFAF5'

/** The finishes those are baked with, which narrows the search to them alone. */
export const MODEL_FINISH = { body: 'gloss', trim: 'satin', stripe: 'gloss', board: 'matte' } as const

/**
 * How close a corner's colour must be to a baked colour, as a share, after
 * the baked shading is taken out. Graphite parts (#2A2C31) sit about 2.3%
 * off the light 4x4's trim (#25272B), so this must stay well under that.
 */
export const MATCH_TOLERANCE = 0.012

// ── The rival teams' colours ──

export interface TeamColours {
  body: PaintId
  trim: PaintId
  stripe: PaintId
}

/**
 * Each works team's colours (proposed with liveries, 29 November 2026): told
 * apart at a glance, and none of them in the factory birch your own truck
 * wears until you paint it. The big sticker on their trucks is the team's
 * name. `rivalPaint` in `src/sim/livery.ts` gives a rival's whole paint
 * (rival trucks on stage use it too).
 */
export const TEAM_COLOURS: Readonly<Record<TeamId, TeamColours>> = {
  brannigan: { body: 'sky', trim: 'graphite', stripe: 'birch' }, // Tundra Dogs
  highbank: { body: 'mustard', trim: 'graphite', stripe: 'black' }, // Goldpan Racing
  hardpan: { body: 'spruce', trim: 'birch', stripe: 'mustard' }, // Ironwood Brothers
  jackrabbit: { body: 'orange', trim: 'birch', stripe: 'graphite' }, // Jackrabbit Sport
}

/**
 * Privateers paint their own trucks: each gets one of these, picked by its
 * race number, with graphite trim (birch on the dark ones). No team name on
 * the side. Contract trucks you prep for a privateer wear the same.
 */
export const PRIVATEER_COLOURS: readonly PaintId[] = ['signal', 'sand', 'silver', 'rally', 'rust', 'plum', 'slate']

/** Stickers you can earn besides sponsors: one for each Long One you win, up to this many. */
export const MAX_LONG_ONE_STICKERS = 3

// ── The decals' look ──

/** The Longlight Supporter sticker: studio purple with a lilac edge and ivory words (a studio piece, so Space Grotesk). */
export const SUPPORTER_DECAL = {
  fill: '#7B3FC4',
  edge: '#B48CE8',
  text: '#FAF9F5',
  words: 'LONGLIGHT SUPPORTER',
} as const

/** Sticker colours: paper and ink from the roadbook. */
export const DECAL_LOOK = {
  paper: '#FBFAF5',
  ink: '#25272B',
  /** Paint lighter than this (0 to 1, as the eye sees it) gets a dark title sticker; darker paint a light one. */
  lightPaint: 0.55,
  /** The decal picture's size (pixels): both sides and the roof share it (`DECAL_BANDS`). Half each way on the Lite tier. */
  width: 2048,
  height: 1280,
} as const

/** A rectangle on the model's side, in its own metres: x forward from the middle, y up from the ground. */
export interface SideRect {
  x0: number
  x1: number
  y0: number
  y1: number
}

/**
 * The roof: rally-raid trucks carry their number on top too, for the
 * helicopters. A rectangle on the roof (x forward, z to the truck's right,
 * in the model's metres), above `minY` so the bed or floor doesn't catch
 * it. It reads the right way up from the truck's left, the side the cameras
 * mostly see.
 */
export interface RoofPlace {
  x0: number
  x1: number
  z0: number
  z1: number
  minY: number
  /** The race number, or the title sticker (the side-by-side has no side panel big enough for it). */
  show: 'number' | 'title'
}

/**
 * Where the stickers go on each class: the title sticker's band and the
 * patches of small stickers (shared out between them, front first). The
 * number goes on the number boards, wherever the model has them, and on the
 * roof. `frame` is the part of the side the stickers' picture covers. Each
 * was placed on a clear painted panel, away from handles, seams and
 * lockers, and checked in screenshots.
 */
export interface DecalPlaces {
  frame: SideRect
  /** On the side; null when it goes on the roof. */
  title: SideRect | null
  stickers: readonly SideRect[]
  roof: RoofPlace
}

export const DECAL_PLACES: Readonly<Record<ClassId, DecalPlaces>> = {
  // The pickup: the title along the bed, small stickers on the front wing, the number on the cab roof.
  light4x4: {
    frame: { x0: -2.6, x1: 2.6, y0: 0.85, y1: 2.15 },
    title: { x0: -2.32, x1: -0.88, y0: 1.04, y1: 1.44 },
    stickers: [{ x0: 1.12, x1: 2.05, y0: 1.04, y1: 1.36 }],
    roof: { x0: -0.5, x1: 0.42, z0: -0.5, z1: 0.5, minY: 1.9, show: 'number' },
  },
  // The cab-over: the title high on the service box behind the shutter, small stickers under it, the number on the cab roof.
  heavy: {
    frame: { x0: -3.2, x1: 3.7, y0: 1.4, y1: 3.2 },
    title: { x0: -2.95, x1: -1.62, y0: 2.2, y1: 2.8 },
    stickers: [{ x0: -2.95, x1: -1.62, y0: 1.56, y1: 1.86 }],
    roof: { x0: 1.6, x1: 2.8, z0: -0.85, z1: 0.85, minY: 3.2, show: 'number' },
  },
  // The side-by-side: little bodywork, so the title goes on the roof and small stickers on the side pods.
  sxs: {
    frame: { x0: -1.8, x1: 1.8, y0: 0.4, y1: 1.2 },
    title: null,
    stickers: [{ x0: 0.33, x1: 0.56, y0: 0.54, y1: 0.7 }, { x0: -0.46, x1: -0.18, y0: 0.54, y1: 0.7 }],
    roof: { x0: -0.66, x1: 0.3, z0: -0.52, z1: 0.52, minY: 1.6, show: 'title' },
  },
}

/** The stickers' picture in three bands, top to bottom (shares of its height): the right side, the left side and the roof. */
export const DECAL_BANDS = { right: [0, 0.4], left: [0.4, 0.8], roof: [0.8, 1] } as const
