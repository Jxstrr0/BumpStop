/**
 * The ground the trucks drive over and the land round it (plan PR 5; the
 * land came with the scenery pass).
 *
 * **The road** is built from the very same road profiles the ride sim drives
 * (`src/sim/ground.ts`), so every washboard ripple, whoop, rock and jump the
 * truck reacts to is there under its wheels. The sim's road is two lines of
 * heights, one under each wheel track. The strip stretches them across a
 * gravel road: the left track, a slight crown in the middle, the right
 * track, then soft shoulders, a ditch and a grassy verge.
 *
 * **The land** carries on from the verge out to the horizon's haze: low and
 * open on the truck's left, where the cameras stand, with a lake now and
 * then; climbing into forested hills on the right, behind the truck. It is
 * a coarse mesh (the road needs a row every 10 cm, the hills one every 4 m),
 * and the two meet along a seam 7 m out whose height both agree on.
 *
 * Nothing here is random: every height and colour comes from the distance
 * along the road and across it, so the land stays put between clips, and a
 * rig's loop has the same land every lap.
 *
 * Distances along the strip are metres into the run, less the strip's
 * `origin`, so numbers stay small and exact on the phone's graphics chip.
 */
import * as THREE from 'three'
import { WINTER_GROUND, type GroundId } from '../data/ground'
import { HOME, HOME_WINTER, type Place } from '../data/places'
import { LAKE_ICE, LAND, LAND_COLOUR, TRACKS } from '../data/scenery'
import { heightAt, type Profile } from '../sim/ground'

/** One piece of the loop, placed along the run: its road starts `offset` metres into the run. */
export interface PlacedPiece {
  profile: Profile
  offset: number
}

/** Ground colours (sRGB): gravel in two tones, plus the odd ones out. */
const GROUND_COLOUR: Record<GroundId, number> = {
  graded: 0xb9a888,
  washboard: 0xb0997a,
  rough: 0xa48d6f,
  whoops: 0xab9473,
  rocks: 0x9a9286,
  jumps: 0xb39a76,
  iceHeaves: 0xc9d3da,
  ice: 0xaec6d6,
  snow: 0xe6eaee,
}
const NIGHT_DIM = 0.62

/** A table of colours, worked out once in the numbers the graphics chip wants (converting each time is slow, and the road is 25,000 corners). */
function paints<K extends string>(table: Readonly<Record<K, number>>): Record<K, THREE.Color> {
  const out = {} as Record<K, THREE.Color>
  for (const key of Object.keys(table) as K[]) out[key] = new THREE.Color().setHex(table[key], THREE.SRGBColorSpace)
  return out
}
const ROAD_PAINT = paints(GROUND_COLOUR)

interface Paint {
  land: Record<keyof typeof LAND_COLOUR, THREE.Color>
  road: Record<GroundId, THREE.Color>
}
const placePaints = new Map<Place, Paint>()
/** A place's own colours for the land and the road, worked out the first time it's driven. */
function paintOf(place: Place): Paint {
  let paint = placePaints.get(place)
  if (!paint) {
    const road = { ...ROAD_PAINT }
    const tint = new THREE.Color().setHex(place.road, THREE.SRGBColorSpace)
    for (const key of Object.keys(road) as GroundId[]) road[key] = road[key].clone().multiply(tint)
    placePaints.set(place, (paint = { land: paints({ ...LAND_COLOUR, ...place.colours }), road }))
  }
  return paint
}

/** A repeatable 0 to 1 number from a position, so colours and trees stay put between rebuilds. */
export function hash2(a: number, b: number): number {
  const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453
  return s - Math.floor(s)
}

/**
 * Where each piece of the loop sits along the run, from the poses in a clip.
 * A piece's road is `piece length + wheelbase` long and the truck drives the
 * middle of it, so the next piece's road starts `piece length` later.
 */
export function placePieces(road: readonly Profile[], wheelbase: number, piece: number, distance: number, x: number): PlacedPiece[] {
  const n = road.length
  const here = distance - x
  const out: PlacedPiece[] = [{ profile: road[piece]!, offset: here }]
  // Two pieces each way is plenty for a strip of a couple of hundred metres.
  let off = here
  for (let k = 1; k <= 2; k++) {
    const prev = road[(((piece - k) % n) + n) % n]!
    off -= prev.length - wheelbase
    out.unshift({ profile: prev, offset: off })
  }
  off = here
  for (let k = 1; k <= 2; k++) {
    off += road[(((piece + k - 1) % n) + n) % n]!.length - wheelbase
    out.push({ profile: road[(piece + k) % n]!, offset: off })
  }
  return out
}

/** The piece that covers run-distance `s` best (furthest from its ends), or null. */
export function pieceAt(pieces: readonly PlacedPiece[], s: number): PlacedPiece | null {
  let best: PlacedPiece | null = null
  let room = 0
  for (const p of pieces) {
    const u = s - p.offset
    const r = Math.min(u, p.profile.length - u)
    if (r > room) {
      room = r
      best = p
    }
  }
  return best
}

/** Road height under the left or right wheel track at run-distance `s`. */
export function roadHeight(pieces: readonly PlacedPiece[], side: 'left' | 'right', s: number): number {
  const p = pieceAt(pieces, s)
  if (!p) return 0
  return heightAt(p.profile[side], p.profile.step, s - p.offset)
}


// --- The land ---------------------------------------------------------------

/** What the land is made from: the road it follows and the season. */
export interface Land {
  pieces: readonly PlacedPiece[]
  /** Half the distance between the wheel tracks (m). */
  halfTrack: number
  /** The country it crosses: its colours, its shape and what grows there (`src/data/places.ts`). */
  place: Place
  /** The loop's length (m) when the road is a lap that comes round again, so the land does too; 0 for a raid stage. */
  lap: number
}

/** The land for a road nobody has given a place: the test track's own, under snow if the road is. */
export function homePlace(road: readonly Profile[]): Place {
  return isWinter(road) ? HOME_WINTER : HOME
}

/** Is this road a winter one? (Any ice or snow piece in it.) */
export function isWinter(road: readonly Profile[]): boolean {
  return road.some((p) => WINTER_GROUND.includes(p.ground))
}

const smooth = (u: number) => {
  const v = Math.min(1, Math.max(0, u))
  return v * v * (3 - 2 * v)
}
const step = (a: number, b: number, x: number) => smooth((x - a) / (b - a))
const mix = (a: number, b: number, u: number) => a + (b - a) * u

/**
 * Smooth lumps, 0 to 1: `a` metres along the road, `b` across it, each lump
 * about `size` metres across. With a `lap` it joins up with itself every
 * lap. `seed` picks which pattern.
 */
export function lumps(a: number, b: number, size: number, lap: number, seed: number): number {
  // Whole lumps per lap, so the pattern meets itself where the lap closes.
  const n = lap > 0 ? Math.max(1, Math.round(lap / size)) : 0
  const u = n ? (a / lap) * n : a / size
  const v = b / size
  const i = Math.floor(u)
  const j = Math.floor(v)
  const fu = smooth(u - i)
  const fv = smooth(v - j)
  const wrap = (k: number) => (n ? ((k % n) + n) % n : k)
  const at = (ii: number, jj: number) => hash2(wrap(ii) + seed * 17.3, jj - seed * 9.1)
  return mix(mix(at(i, j), at(i + 1, j), fu), mix(at(i, j + 1), at(i + 1, j + 1), fu), fv)
}

/** How much of a lake there is here, 0 (dry land) to 1 (the middle of one). Lakes lie on the left; wet country has ponds on the right too. */
function lake(land: Land, s: number, z: number): number {
  const { lakes, ponds } = land.place.shape
  const d = Math.abs(z) - LAND.seam
  // No water this near the road, nor past the far shore.
  if (d <= 6 || d >= 110 || lakes === 0) return 0
  if (z > 0) return ponds ? step(0.52, 0.66, lumps(s, z, 46, land.lap, 13)) * step(6, 16, d) * (1 - step(48, 75, d)) : 0
  // More lake is a lower bar for the same lumps.
  const bar = 0.56 + (1 - lakes) * 0.16
  return step(bar, bar + 0.14, lumps(s, z, 85, land.lap, 3)) * step(6, 20, d) * (1 - step(70, 110, d))
}

/** How far out on a frozen lake the road is at `s`: 0 on land, 1 on the ice, easing between them where it comes ashore. */
export function onLake(land: Land, s: number): number {
  const here = pieceAt(land.pieces, s)
  if (here?.profile.ground !== 'ice') return 0
  let room = Infinity
  for (const p of land.pieces) {
    if (p.profile.ground === 'ice') continue
    room = Math.min(room, Math.max(p.offset - s, s - p.offset - p.profile.length))
  }
  return smooth((room + 2) / LAKE_ICE.landing)
}

/** How wooded it is here, 0 (open heath) to 1 (thick forest). Mostly forest on the right, mostly open on the left. */
export function wood(land: Land, s: number, z: number): number {
  const more = land.place.forest
  if (z > 0) return step(0.3 - more, 0.46 - more, lumps(s, z * 0.6, 95, land.lap, 5))
  return step(0.46 - more, 0.64 - more, lumps(s, z * 0.8, 80, land.lap, 6)) * (1 - lake(land, s, z))
}

/** What is the same all the way across the land at one spot along the road: worked out once a row, not once a point. */
interface Row {
  s: number
  /** How far out on a frozen lake (`onLake`). */
  ice: number
  /** The bank's height here, and how far past the seam it stands (m). */
  bankHigh: number
  bankAt: number
}

function rowAt(land: Land, s: number): Row {
  const b = land.place.shape.bank
  return {
    s,
    ice: onLake(land, s),
    bankHigh: b ? b.high * (0.55 + 0.6 * lumps(s, 0, 130, land.lap, 14)) : 0,
    bankAt: b ? b.at + (lumps(s, 0, 90, land.lap, 15) - 0.5) * 9 : 0,
  }
}

/** The long bank beside the road (an esker, a pit wall): its height at `d` metres past the seam. */
function bank(land: Land, row: Row, d: number): number {
  const b = land.place.shape.bank
  if (!b) return 0
  const { bankHigh: high, bankAt: at } = row
  if (b.kind === 'step') return high * step(at, at + b.width, d)
  return high * step(at - b.width, at, d) * (1 - step(at, at + b.width * 1.4, d))
}

/**
 * The land's height on this row, `z` metres across the road (+ to the
 * truck's right), from the seam outwards. The road is at about 0.
 */
function landShape(land: Land, row: Row, z: number): number {
  if (row.ice === 0) return dryShape(land, row, z)
  // Out on a lake: flat ice to the far shore.
  const [near, far] = LAKE_ICE.shore
  const out = row.ice * (1 - step(near, far, Math.abs(z) - LAND.seam))
  const flat = LAKE_ICE.level + 0.05 * (lumps(row.s, z, 9, land.lap, 16) - 0.5)
  return out === 1 ? flat : mix(dryShape(land, row, z), flat, out)
}

function dryShape(land: Land, row: Row, z: number): number {
  const s = row.s
  const { hills, roll: lumpy } = land.place.shape
  const d = Math.max(0, Math.abs(z) - LAND.seam)
  const roll = (lumps(s, z, 38, land.lap, 1) * 2 - 1) * lumpy
  const bump = (lumps(s, z, 11, land.lap, 2) * 2 - 1) * lumpy
  if (z > 0) {
    // The backdrop: a bank, then hills that climb the further you look.
    const h = 0.3 + (0.05 * d + 0.0007 * d * d) * hills + roll * (0.28 + (d / 22) * Math.min(1, hills + 0.15)) + bump * (0.07 + d / 170) + bank(land, row, d)
    return mix(h, -1.3, lake(land, s, z))
  }
  // The camera's side: low and open, rising only far off, with lake basins.
  let h = 0.04 + 0.01 * d + roll * (0.12 + d / 50) + bump * (0.05 + d / 400)
  if (d > 60) h += 0.0011 * (d - 60) * (d - 60) * hills
  return mix(h, -1.3, lake(land, s, z))
}

/** Land colour at a spot on this row, into `out` (linear). `h` is the height there. */
function landColour(land: Land, row: Row, z: number, h: number, out: THREE.Color): THREE.Color {
  const { s, ice } = row
  const paint = paintOf(land.place).land
  const patch = lumps(s, z, 9, land.lap, 11)
  const d = Math.abs(z) - LAND.seam
  if (land.place.winter) {
    // Snow, bluer in the hollows; lake ice shows through where the wind has swept it.
    out.copy(paint.snow).lerp(paint.snowShade, patch * 0.7)
    if (h < LAND.water + 0.02) out.lerp(paint.ice, 0.8)
    if (ice > 0) out.lerp(paint.ice, ice * 0.9 * step(0.4, 0.62, lumps(s, z * 1.6, 17, land.lap, 17)) * (1 - step(LAKE_ICE.shore[0], LAKE_ICE.shore[0] + 15, d)))
    return out
  }
  out.copy(paint.grass).lerp(paint.moss, step(0.35, 0.7, patch))
  // Heather on the open ground, needles and moss under the trees.
  const heath = step(0.5, 0.66, lumps(s, z, 26, land.lap, 12))
  out.lerp(paint.heath, heath * 0.75)
  const far = step(1, 6, d)
  out.lerp(paint.forestFloor, wood(land, s, z) * far * 0.85)
  // An esker or a pit wall shows its sand where it's steep (never right beside the road).
  if (z > 0 && d > 0 && land.place.shape.bank) {
    const slope = Math.abs(bank(land, row, d + 3) - bank(land, row, d - 3))
    out.lerp(paint.sand, step(1, 2.6, slope) * (0.6 + 0.4 * patch))
  }
  // Frost lies in the open and in the hollows.
  if (land.place.frost > 0) out.lerp(paint.snow, land.place.frost * step(0.45, 0.75, lumps(s, z, 6, land.lap, 18)))
  // A sandy shore round the lakes, and mud under the water.
  const shore = 1 - step(LAND.water + 0.05, LAND.water + 0.5, h)
  out.lerp(paint.sand, shore)
  if (h < LAND.water) out.multiplyScalar(0.6)
  return out
}

export interface StripOptions {
  /** Run-distance of the fine road's start and end (m): whole rows of the land (`LAND.step`). */
  from: number
  to: number
  /** The run-distance that sits at x = 0 in the scene. */
  origin: number
  /** Metres between rows along the fine road. */
  step: number
  night: boolean
}

/** Round a stretch of road outwards to whole rows of the land. */
export function wholeRows(from: number, to: number): { from: number; to: number } {
  return { from: Math.floor(from / LAND.step) * LAND.step, to: Math.ceil(to / LAND.step) * LAND.step }
}

type ColumnKind = 'left' | 'right' | 'mid' | 'shoulder' | 'ditch' | 'verge' | 'seam'

/**
 * Lateral columns across the road strip (m, + to the truck's right) and how
 * each gets its height: from a wheel track, between them, or as verge.
 */
function columns(halfTrack: number): { z: number; kind: ColumnKind }[] {
  const edge = halfTrack + 0.9
  return [
    { z: -LAND.seam, kind: 'seam' }, { z: -edge - 3.2, kind: 'verge' }, { z: -edge - 1.6, kind: 'ditch' }, { z: -edge, kind: 'shoulder' },
    { z: -halfTrack - 0.25, kind: 'left' }, { z: -halfTrack, kind: 'left' }, { z: -halfTrack + 0.25, kind: 'left' },
    { z: 0, kind: 'mid' },
    { z: halfTrack - 0.25, kind: 'right' }, { z: halfTrack, kind: 'right' }, { z: halfTrack + 0.25, kind: 'right' },
    { z: edge, kind: 'shoulder' }, { z: edge + 1.6, kind: 'ditch' }, { z: edge + 3.2, kind: 'verge' }, { z: LAND.seam, kind: 'seam' },
  ]
}

/** The road, its verges and the land round it, as drawn: two meshes and the height of the ground anywhere on them. */
export interface Ground {
  land: Land
  strip: THREE.BufferGeometry
  hills: THREE.BufferGeometry
  /** Run-distance the land starts and ends at (m). */
  from: number
  to: number
  /** The ground's height at `s` along the road and `z` across it (m), as drawn, so things stand on it. */
  at(s: number, z: number): number
}

/**
 * Light the mesh: each corner's normal is the sum of its triangles' (the same
 * sums, rounding and all, as three.js's `computeVertexNormals`, so nothing
 * looks different). Written straight on the arrays because this runs at every
 * camera cut, on about 25,000 corners, and three.js's own took long enough
 * there to drop frames.
 */
export function gridNormals(pos: Float32Array, index: Uint16Array | Uint32Array): Float32Array {
  const out = new Float32Array(pos.length)
  for (let i = 0; i < index.length; i += 3) {
    const a = index[i]! * 3
    const b = index[i + 1]! * 3
    const c = index[i + 2]! * 3
    const bx = pos[b]!
    const by = pos[b + 1]!
    const bz = pos[b + 2]!
    const ux = pos[c]! - bx
    const uy = pos[c + 1]! - by
    const uz = pos[c + 2]! - bz
    const vx = pos[a]! - bx
    const vy = pos[a + 1]! - by
    const vz = pos[a + 2]! - bz
    const nx = uy * vz - uz * vy
    const ny = uz * vx - ux * vz
    const nz = ux * vy - uy * vx
    out[a]! += nx
    out[a + 1]! += ny
    out[a + 2]! += nz
    out[b]! += nx
    out[b + 1]! += ny
    out[b + 2]! += nz
    out[c]! += nx
    out[c + 1]! += ny
    out[c + 2]! += nz
  }
  for (let i = 0; i < out.length; i += 3) {
    const x = out[i]!
    const y = out[i + 1]!
    const z = out[i + 2]!
    const k = 1 / (Math.sqrt(x * x + y * y + z * z) || 1)
    out[i] = x * k
    out[i + 1] = y * k
    out[i + 2] = z * k
  }
  return out
}

/** Room for a mesh's corner numbers: `squares` squares of two triangles, out of `corners` corners. */
function indexFor(corners: number, squares: number): Uint16Array | Uint32Array {
  return corners > 65535 ? new Uint32Array(squares * 6) : new Uint16Array(squares * 6)
}

/** Build the road strip and the land round it for a stretch of the run. */
export function buildGround(land: Land, o: StripOptions): Ground {
  const dim = o.night ? NIGHT_DIM : 1
  const c = new THREE.Color()

  // --- The land: a grid each side, from the seam out to the haze. ---
  const from = o.from - LAND.reach
  const to = o.to + LAND.reach
  const rows = Math.round((to - from) / LAND.step) + 1
  const cols = LAND.columns
  const nc = cols.length
  // Heights of both sides' grids: [side][row][column], left first.
  const heights = new Float32Array(2 * rows * nc)
  const pos = new Float32Array(2 * rows * nc * 3)
  const col = new Float32Array(2 * rows * nc * 3)
  for (let side = 0; side < 2; side++) {
    const sign = side === 0 ? -1 : 1
    for (let r = 0; r < rows; r++) {
      const s = from + r * LAND.step
      const row = rowAt(land, s)
      for (let k = 0; k < nc; k++) {
        const z = sign * cols[k]!
        const h = landShape(land, row, z)
        const v = (side * rows + r) * nc + k
        heights[v] = h
        pos[v * 3] = s - o.origin
        pos[v * 3 + 1] = h
        pos[v * 3 + 2] = z
        landColour(land, row, z, h, c)
        const shade = (0.93 + hash2(r * 3.1 + k, side + 7.7) * 0.12) * dim
        col[v * 3] = c.r * shade
        col[v * 3 + 1] = c.g * shade
        col[v * 3 + 2] = c.b * shade
      }
    }
  }
  const index = indexFor(2 * rows * nc, 2 * (rows - 1) * (nc - 1))
  let at = 0
  for (let side = 0; side < 2; side++) {
    for (let r = 0; r < rows - 1; r++) {
      for (let k = 0; k < nc - 1; k++) {
        const a = (side * rows + r) * nc + k
        const b = a + nc
        // Wound so both sides face up (the left side's columns run the other way).
        index[at++] = a
        index[at++] = side === 1 ? a + 1 : b
        index[at++] = side === 1 ? b : a + 1
        index[at++] = b
        index[at++] = side === 1 ? a + 1 : b + 1
        index[at++] = side === 1 ? b + 1 : a + 1
      }
    }
  }
  const hills = new THREE.BufferGeometry()
  hills.setAttribute('position', new THREE.BufferAttribute(pos, 3))
  hills.setAttribute('color', new THREE.BufferAttribute(col, 3))
  hills.setAttribute('normal', new THREE.BufferAttribute(gridNormals(pos, index), 3))
  hills.setIndex(new THREE.BufferAttribute(index, 1))

  /** The land's height as drawn (on its triangles), `d` metres out on one side. */
  function onLand(s: number, side: number, d: number): number {
    const u = Math.min(rows - 1.0001, Math.max(0, (s - from) / LAND.step))
    const r = Math.floor(u)
    let k = 0
    while (k < nc - 2 && cols[k + 1]! <= d) k++
    const fu = u - r
    const fv = Math.min(1, Math.max(0, (d - cols[k]!) / (cols[k + 1]! - cols[k]!)))
    const a = (side * rows + r) * nc + k
    const h00 = heights[a]!
    const h01 = heights[a + 1]!
    const h10 = heights[a + nc]!
    const h11 = heights[a + nc + 1]!
    // Each square is two triangles, split corner to corner.
    return fu + fv <= 1 ? h00 + fu * (h10 - h00) + fv * (h01 - h00) : h11 + (1 - fu) * (h01 - h11) + (1 - fv) * (h10 - h11)
  }

  // --- The road strip: fine rows under the clip, coarser ones running off into the haze. ---
  const lanes = columns(land.halfTrack)
  const nl = lanes.length
  const profile = new Float32Array(nl)
  /** Heights across the road on this row, into `profile`. Returns the ground the road is made of there. */
  function across({ s, ice }: Row): GroundId {
    const left = roadHeight(land.pieces, 'left', s)
    const right = roadHeight(land.pieces, 'right', s)
    const seamL = onLand(s, 0, LAND.seam)
    const seamR = onLand(s, 1, LAND.seam)
    for (let k = 0; k < nl; k++) {
      const { z, kind } = lanes[k]!
      let y: number
      switch (kind) {
        case 'left': y = left; break
        case 'right': y = right; break
        // A slight crown between the ruts, so the middle of the road isn't flat.
        case 'mid': y = (left + right) / 2 + 0.03; break
        case 'shoulder': y = (z < 0 ? left : right) * 0.4 + 0.02; break
        case 'ditch': y = -0.35 + hash2(Math.round(s * 2), k) * 0.08; break
        case 'verge': y = mix(-0.2, z < 0 ? seamL : seamR, 0.7) + hash2(Math.round(s), k) * 0.06; break
        default: y = z < 0 ? seamL : seamR
      }
      // An ice road has no ditches: ploughed ice, level with the lake.
      if (ice > 0 && (kind === 'ditch' || kind === 'verge')) y = mix(y, LAKE_ICE.level, ice)
      profile[k] = y
    }
    return pieceAt(land.pieces, s)?.profile.ground ?? 'graded'
  }

  const along: number[] = []
  for (let s = from; s < o.from - 1e-6; s += LAND.farStep) along.push(s)
  const fine = Math.max(1, Math.ceil((o.to - o.from) / o.step))
  for (let i = 0; i <= fine; i++) along.push(Math.min(o.to, o.from + i * o.step))
  for (let s = o.to + LAND.farStep; s <= to + 1e-6; s += LAND.farStep) along.push(s)
  const nr = along.length
  const spos = new Float32Array(nr * nl * 3)
  const scol = new Float32Array(nr * nl * 3)
  // The tire tracks' picture: whole pictures per lap, so a lap's end meets its start.
  const suv = new Float32Array(nr * nl * 2)
  const tile = land.lap > 0 ? land.lap / Math.max(1, Math.round(land.lap / TRACKS.length)) : TRACKS.length
  const tileFrom = Math.floor(from / tile) * tile
  const paint = paintOf(land.place)
  const winter = land.place.winter
  const verge = winter ? paint.land.snow : paint.land.grass
  const ditch = winter ? paint.land.snowShade : paint.land.moss
  const shoulder = winter ? paint.land.snow : paint.road.graded
  for (let r = 0; r < nr; r++) {
    const s = along[r]!
    const row = rowAt(land, s)
    const ground = across(row)
    for (let k = 0; k < nl; k++) {
      const { z, kind } = lanes[k]!
      const n = hash2(Math.round(s * 2), k)
      const i = (r * nl + k) * 3
      spos[i] = s - o.origin
      spos[i + 1] = profile[k]!
      spos[i + 2] = z
      // Bare rock takes no tracks: those rows read the picture's plain edge.
      suv[(r * nl + k) * 2] = ground === 'rocks' ? 2 : 0.5 + z / (land.halfTrack * 2 * TRACKS.half)
      suv[(r * nl + k) * 2 + 1] = (s - tileFrom) / tile
      let shade = (0.9 + n * 0.16) * dim
      if (kind === 'seam') {
        // The same colour the land has here, so the join doesn't show.
        landColour(land, row, z, profile[k]!, c)
        shade = 0.99 * dim
      } else if (kind === 'verge') c.copy(verge)
      else if (kind === 'ditch') c.copy(ditch)
      else if (kind === 'shoulder') c.copy(shoulder)
      else {
        c.copy(paint.road[ground])
        // Ruts are darker, and every patch varies a little so the eye can read the speed.
        if (kind !== 'mid') shade *= Math.abs(Math.abs(z) - land.halfTrack) < 0.01 ? 0.86 : 0.93
      }
      scol[i] = c.r * shade
      scol[i + 1] = c.g * shade
      scol[i + 2] = c.b * shade
    }
  }
  const sindex = indexFor(nr * nl, (nr - 1) * (nl - 1))
  at = 0
  for (let r = 0; r < nr - 1; r++) {
    for (let k = 0; k < nl - 1; k++) {
      const a = r * nl + k
      const b = a + nl
      sindex[at++] = a
      sindex[at++] = a + 1
      sindex[at++] = b
      sindex[at++] = b
      sindex[at++] = a + 1
      sindex[at++] = b + 1
    }
  }
  const strip = new THREE.BufferGeometry()
  strip.setAttribute('position', new THREE.BufferAttribute(spos, 3))
  strip.setAttribute('color', new THREE.BufferAttribute(scol, 3))
  strip.setAttribute('uv', new THREE.BufferAttribute(suv, 2))
  strip.setAttribute('normal', new THREE.BufferAttribute(gridNormals(spos, sindex), 3))
  strip.setIndex(new THREE.BufferAttribute(sindex, 1))

  return {
    land,
    strip,
    hills,
    from,
    to,
    at(s, z) {
      const d = Math.abs(z)
      if (d >= LAND.seam) return onLand(s, z < 0 ? 0 : 1, d)
      across(rowAt(land, s))
      let k = 0
      while (k < nl - 2 && lanes[k + 1]!.z <= z) k++
      const u = Math.min(1, Math.max(0, (z - lanes[k]!.z) / (lanes[k + 1]!.z - lanes[k]!.z)))
      return mix(profile[k]!, profile[k + 1]!, u)
    },
  }
}
