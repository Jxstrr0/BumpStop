/**
 * The scenery round the road: Birchland's spruce and birch, rocks, heather
 * and fireweed, dry-stone walls, power poles, roadbook caution boards, and
 * the test loop's start line, and the people who come to watch a raid.
 *
 * The pieces are made in Blender (`scripts/blender/make-scenery.py` writes
 * `public/models/scenery.glb.gz`): one small mesh each, with its colours
 * painted on. Here each piece is drawn as many times as it's planted in one
 * go (an "instanced mesh"), so a whole forest costs a handful of draw calls.
 *
 * Where things stand comes from tables in `src/data/scenery.ts` and from
 * the land itself (`src/render/terrain.ts`): nothing is random, so the same
 * stretch of road always has the same trees.
 *
 * **The rule that matters:** nothing tall stands between the cameras (on
 * the truck's left) and the truck. The suspension is the show.
 */
import * as THREE from 'three'
import { CROWD } from '../data/crowd'
import type { Line } from '../data/places'
import { CAUTION, LAKE_ICE, LAND, ROADSIDE, START_LINE } from '../data/scenery'
import { loadGlb } from './glb'
import { hash2, lumps, onLake, pieceAt, wood, type Ground } from './terrain'

/** Every piece's shape, by name. */
export type Kit = ReadonlyMap<string, THREE.BufferGeometry>

/** The two kits: Birchland's own scenery, and what the raids add to it (`src/data/places.ts`). */
export type KitName = 'scenery' | 'raidside'

const kits = new Map<KitName, Promise<Kit>>()

/** Fetch a scenery kit (once; every view shares it). */
export function loadKit(name: KitName = 'scenery'): Promise<Kit> {
  const had = kits.get(name)
  if (had) return had
  const kit = loadGlb(name).then((root) => {
    const out = new Map<string, THREE.BufferGeometry>()
    root.updateMatrixWorld(true)
    root.traverse((o) => {
      const mesh = o as THREE.Mesh
      if (!mesh.isMesh) return
      out.set(mesh.name, mesh.geometry.clone().applyMatrix4(mesh.matrixWorld))
    })
    return out
  })
  // A failed fetch isn't kept: the next view tries again.
  kit.catch(() => kits.delete(name))
  kits.set(name, kit)
  return kit
}

/** The one material every piece shares: its colours are painted on the mesh. Grass blades are single cards, so both faces draw. */
export function kitMaterial(): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, metalness: 0, side: THREE.DoubleSide })
}

/** A piece called `Glow_<name>` is the part of `<name>` that gives off light: it stands on the same spot and never dims. */
const GLOW = 'Glow_'

/** How dark the scenery goes on a night stage. */
const NIGHT_DIM = 0.5

/** Somewhere to stand scenery: call `begin`, `put` each piece, then `end`. */
export interface Planter {
  begin(): void
  /** Stand a piece at a spot: `turn` radians about the upright, `size` times its own size, `tint` lighter or darker. */
  put(piece: string, x: number, y: number, z: number, turn?: number, size?: number, tint?: number): void
  end(night: boolean): void
}

/** People who watch the truck go by (`Props.watch`). */
const FAN = 'Fan_'

const UP = new THREE.Vector3(0, 1, 0)
const m = new THREE.Matrix4()
const q = new THREE.Quaternion()
const p = new THREE.Vector3()
const s = new THREE.Vector3()

/** Many copies of the kit's pieces, each kind drawn in one go. */
export class Props implements Planter {
  readonly group = new THREE.Group()
  readonly material = kitMaterial()
  private glow = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide })
  private meshes = new Map<string, THREE.InstancedMesh>()
  /** Per piece: x, y, z, turn, size, tint for each copy. */
  private lists = new Map<string, number[]>()

  constructor(private kit: Kit) {}

  /** Add another kit's pieces. */
  add(more: Kit): void {
    this.kit = new Map([...this.kit, ...more])
  }

  begin(): void {
    for (const list of this.lists.values()) list.length = 0
  }

  put(piece: string, x: number, y: number, z: number, turn = 0, size = 1, tint = 1): void {
    let list = this.lists.get(piece)
    if (!list) this.lists.set(piece, (list = []))
    list.push(x, y, z, turn, size, tint)
    if (this.kit.has(GLOW + piece)) this.put(GLOW + piece, x, y, z, turn, size)
  }

  end(night: boolean): void {
    const c = new THREE.Color()
    for (const [piece, list] of this.lists) {
      const lit = piece.startsWith(GLOW)
      const dim = night && !lit ? NIGHT_DIM : 1
      const count = list.length / 6
      let mesh = this.meshes.get(piece)
      if (count > (mesh?.instanceMatrix.count ?? 0)) {
        // Not enough room: make a bigger one, with some to spare for the next stretch.
        const geometry = this.kit.get(piece)
        if (!geometry) continue
        if (mesh) {
          this.group.remove(mesh)
          mesh.dispose()
        }
        mesh = new THREE.InstancedMesh(geometry, lit ? this.glow : this.material, Math.ceil(count * 1.4) + 4)
        // Scenery neither casts nor takes the truck's shadow (the sun's shadow only reaches round the truck).
        mesh.castShadow = false
        mesh.receiveShadow = false
        mesh.frustumCulled = false
        this.meshes.set(piece, mesh)
        this.group.add(mesh)
      }
      if (!mesh) continue
      for (let i = 0; i < count; i++) {
        const k = i * 6
        p.set(list[k]!, list[k + 1]!, list[k + 2]!)
        q.setFromAxisAngle(UP, list[k + 3]!)
        s.setScalar(list[k + 4]!)
        mesh.setMatrixAt(i, m.compose(p, q, s))
        mesh.setColorAt(i, c.setScalar(list[k + 5]! * dim))
      }
      mesh.count = count
      mesh.visible = count > 0
      mesh.instanceMatrix.needsUpdate = true
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
    }
  }

  /**
   * The spectators turn to follow a truck at `x` along the road, and the
   * keen ones jump as it passes. `time` is the clip's own clock (s), so
   * they slow down and stop when it does; null keeps their feet still.
   */
  watch(x: number, time: number | null): void {
    for (const [piece, list] of this.lists) {
      const mesh = piece.startsWith(FAN) ? this.meshes.get(piece) : undefined
      if (!mesh) continue
      for (let i = 0; i * 6 < list.length; i++) {
        const k = i * 6
        const px = list[k]!
        const pz = list[k + 2]!
        const ahead = px - x
        if (Math.abs(ahead) > CROWD.watch) continue
        const near = 1 - Math.abs(ahead) / CROWD.jump
        const keen = hash2(px, pz)
        const hop = time !== null && near > 0 && keen > 0.35
          ? Math.abs(Math.sin((time * CROWD.beat + keen) * Math.PI)) * CROWD.hop * keen * Math.min(1, near * 2) : 0
        // Everyone is made facing the road (-z).
        m.compose(p.set(px, list[k + 1]! + hop, pz), q.setFromAxisAngle(UP, Math.atan2(ahead, pz)), s.setScalar(list[k + 4]!))
        mesh.setMatrixAt(i, m)
      }
      mesh.instanceMatrix.needsUpdate = true
    }
  }

  dispose(): void {
    for (const mesh of this.meshes.values()) mesh.dispose()
    this.material.dispose()
    this.glow.dispose()
  }
}

export interface PlantOptions {
  /** Run-distance of the fine road's start and end (m): small things are only planted near it. */
  from: number
  to: number
  /** The run-distance at x = 0 in the scene. */
  origin: number
  /** How far out on the left the cameras stand (m): nothing tall is planted nearer than this on that side. */
  lane: number
  /** The graphics tier's share of the scenery (1 is Full). */
  cover: number
  night: boolean
  /** The road is a rig's loop: stand the start line at the top of the lap. */
  loop: boolean
  /** Front axle to rear axle (m). */
  wheelbase: number
}

/** A power line's wires, drawn as thin lines from pole to pole. */
export class Wires {
  readonly lines: THREE.LineSegments
  private material = new THREE.LineBasicMaterial({ color: 0x3a3b41 })

  constructor() {
    this.lines = new THREE.LineSegments(new THREE.BufferGeometry(), this.material)
    this.lines.frustumCulled = false
  }

  /** `poles`: x, y, z of each pole's foot, in order along the road; a gap in the line is a NaN x. */
  set(poles: readonly number[], night: boolean): void {
    const pts: number[] = []
    const SAG = 0.9
    const PARTS = 6
    for (let i = 0; i + 5 < poles.length; i += 3) {
      const [x0, y0, z0, x1, y1, z1] = [poles[i]!, poles[i + 1]!, poles[i + 2]!, poles[i + 3]!, poles[i + 4]!, poles[i + 5]!]
      if (Number.isNaN(x0) || Number.isNaN(x1)) continue
      // Three wires, one per insulator on the crossarm (see `power_pole` in the Blender script).
      for (const dz of [-0.85, 0, 0.85]) {
        for (let k = 0; k < PARTS; k++) {
          for (const u of [k / PARTS, (k + 1) / PARTS]) {
            // A hanging wire dips most in the middle.
            pts.push(x0 + (x1 - x0) * u, y0 + (y1 - y0) * u + 7.86 - SAG * 4 * u * (1 - u), z0 + (z1 - z0) * u + dz)
          }
        }
      }
    }
    this.lines.geometry.dispose()
    this.lines.geometry = new THREE.BufferGeometry()
    this.lines.geometry.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3))
    this.material.color.setHex(night ? 0x0c0d10 : 0x3a3b41)
    this.lines.visible = pts.length > 0
  }

  dispose(): void {
    this.lines.geometry.dispose()
    this.material.dispose()
  }
}

const mod = (a: number, n: number) => ((a % n) + n) % n

/**
 * Plant a stretch of road: the forest and ground cover from the tables,
 * then the things people put there. Returns the power poles' feet for the
 * wires (`Wires.set`).
 */
export function plant(props: Planter, ground: Ground, o: PlantOptions): number[] {
  const land = ground.land
  const lap = land.lap
  const edge = land.halfTrack + 0.9
  props.begin()
  const here = (s: number, z: number, piece: string, turn = 0, size = 1, tint = 1, sink = 0) =>
    props.put(piece, s - o.origin, ground.at(s, z) - sink, z, turn, size, tint)
  /** A spacing near `want` that divides the lap, so things come round in the same place each lap. */
  const every = (want: number) => (lap > 0 ? lap / Math.max(1, Math.round(lap / want)) : want)

  /** One spot every `want` metres or so, the same each lap: its number `n`, and `s` along the road. */
  const spots = (want: number, salt: number, at?: number) => {
    // One exact spot a lap, or one somewhere in every `want` metres.
    const gap = at === undefined ? every(want) : lap
    const out: { n: number; s: number; gap: number }[] = []
    for (let k = Math.floor(ground.from / gap); k * gap <= ground.to; k++) {
      const n = (lap > 0 ? mod(k, Math.round(lap / gap)) : k) + place.seed
      out.push({ n, s: at === undefined ? (k + 0.2 + hash2(n, salt) * 0.6) * gap : k * gap + at, gap })
    }
    return out
  }

  // --- Things people put there (first, so the forest can leave room for them). ---
  /** Circles to keep clear: s, z, radius. */
  const clear: number[] = []
  /** Is this spot, with `room` metres round it, inside one of them? */
  const blocked = (s: number, z: number, room = 0) => {
    for (let i = 0; i < clear.length; i += 3) {
      if (Math.hypot(s - clear[i]!, z - clear[i + 1]!) < clear[i + 2]! + room) return true
    }
    return false
  }
  const place = land.place
  /** On the ice of a lake, on dry land, or (coming ashore) neither. */
  const iceAt = (s: number) => onLake(land, s) > 0.7
  const dryAt = (s: number) => onLake(land, s) === 0
  const lineRuns = (s: number) => place.poles === 'all' || (place.poles === 'some' && dryAt(s) && lumps(s, 0, 420, lap, 7) > 0.5)
  /** Does this fence, wall or bank run here? (The first of them keeps the test track's walls where they were.) */
  const runs = (l: Line, i: number, s: number) =>
    (l.piece !== 'Wall' || o.cover >= ROADSIDE.wallCover) &&
    // A fence stops where people stand behind their tape instead.
    (l.out < CROWD.tape - 0.5 || !gatherings.some((g) => Math.abs(g.s - s) < tapeHalf + ROADSIDE.lineLength / 2)) && (l.ice ? iceAt(s) : dryAt(s)) && lumps(s, 0, 260, lap, 8 + i * 0.37) > 1 - l.share

  /** Leave room by a loop's start line for its hut and pennants. */
  const nearStart = (s: number) => o.loop && lap > 0 && mod(s, lap) < START_LINE.room

  // Where people have gathered: more of them where the road is worth watching.
  const crowd = place.crowd
  const gatherings = crowd
    ? spots(CROWD.every, 61).flatMap(({ n, s }) => {
      const at = pieceAt(land.pieces, s)?.profile.ground
      const rough = !!at && CAUTION[at] !== undefined
      if (hash2(n, 63) > (rough ? crowd.rough : crowd.plain)) return []
      if (nearStart(s)) return []
      // Dry feet only.
      if (ground.at(s, CROWD.tape + 2) < LAND.water + 0.3) return []
      return [{ n, s, rough }]
    })
    : []
  const tapeHalf = (CROWD.tapes * CROWD.tapeLength) / 2

  // Marker posts down the far side.
  const postGap = every(ROADSIDE.postEvery)
  for (let k = Math.ceil(ground.from / postGap); k * postGap <= ground.to; k++) {
    // Out on a lake the road is marked with spruce boughs stood in the snow, as real ice roads are.
    if (iceAt(k * postGap)) here(k * postGap, edge + 1.5, 'IceMarker', k)
    else here(k * postGap, edge + 0.55, 'Post')
  }

  // A caution board before rough ground, like the roadbook's own danger marks.
  land.pieces.forEach((p, i) => {
    const marks = CAUTION[p.profile.ground]
    const before = land.pieces[i - 1]?.profile.ground
    if (!marks || before === p.profile.ground) return
    const s = p.offset + o.wheelbase / 2 - ROADSIDE.boardBefore
    if (s > ground.from && s < ground.to) here(s, edge + 0.7, `Board_${marks}`, 0, 1, 1, 0.05)
  })

  // A power line down the right, where one runs.
  const poles: number[] = []
  const poleGap = every(ROADSIDE.poleEvery)
  for (let k = Math.ceil(ground.from / poleGap); k * poleGap <= ground.to; k++) {
    const s = k * poleGap
    if (!lineRuns(s)) {
      poles.push(NaN, 0, 0)
      continue
    }
    const y = ground.at(s, ROADSIDE.poleOut)
    props.put('Pole', s - o.origin, y - 0.1, ROADSIDE.poleOut, (hash2(k, 3) - 0.5) * 0.1)
    poles.push(s - o.origin, y - 0.1, ROADSIDE.poleOut)
    if (place.crowd) clear.push(s, ROADSIDE.poleOut, 1)
  }

  // Walls (with a gate now and then), fences and snowbanks along the right, in lengths.
  place.lines.forEach((line, i) => {
    const gap = every(line.length ?? ROADSIDE.lineLength)
    for (let k = Math.ceil((o.from - 60) / gap); k * gap <= o.to + 90; k++) {
      const s = k * gap
      if (!runs(line, i, s)) continue
      const gate = line.piece === 'Wall' && mod(k, 23) === 11
      here(s, line.out, gate ? 'Gate' : line.piece, 0, 1, 0.92 + hash2(k, 5) * 0.14, gate ? 0 : 0.06)
    }
  })

  // A stone bothy back from the road, its door to the road, and a cairn on the verge further on.
  if (place.bothies) {
    for (const { n, s, gap } of spots(ROADSIDE.bothyEvery, 21)) {
      const z = 15 + hash2(n, 22) * 5
      if (s > ground.from && s < ground.to) {
        here(s, z, 'Bothy', Math.PI + (hash2(n, 23) - 0.5) * 0.5, 1, 1, 0.15)
        clear.push(s, z, 8.5)
      }
      const cairn = s + gap * 0.45
      if (cairn > ground.from && cairn < ground.to) here(cairn, edge + 4.2, 'Cairn', hash2(n, 24) * 6)
    }
  }

  // What the place has standing back from the road: farmyards, log decks, ice huts, a headframe.
  place.stands.forEach((stand, i) => {
    for (const { n, s } of spots(stand.every, 41 + i, stand.at)) {
      if (s < ground.from + 12 || s > ground.to - 12 || (stand.at === undefined && nearStart(s)) || !(stand.ice ? iceAt(s) : dryAt(s))) continue
      const z = stand.near + hash2(n, 47 + i) * (stand.far - stand.near)
      const group = stand.groups[Math.floor(hash2(n, 53 + i) * stand.groups.length)]!
      // Not on top of something else, and not in a pond or half in one.
      if (stand.clear > 0 && group.some(([, along, out]) => blocked(s + along, z + out, stand.clear))) continue
      if (!stand.ice && group.some(([, along, out]) => ground.at(s + along, z + out) < LAND.water + 0.35)) continue
      for (const [piece, along, out, turn = 0, size = 1] of group) {
        // On the lowest of the ground under it, so nothing big stands with a corner in the air.
        const reach = stand.clear > 7 ? 2 : 0
        const y = Math.min(...[-reach, reach].flatMap((a) => [-reach, reach].map((b) => ground.at(s + along + a, z + out + b))))
        props.put(piece, s + along - o.origin, y - 0.05, z + out, turn, size)
        if (stand.clear > 0) clear.push(s + along, z + out, stand.clear)
      }
    }
  })

  // The people: tape along the front, a marshal at one end, everyone else behind it, and a camp behind them if there's room.
  if (crowd) for (const { n, s, rough } of gatherings) {
    const tape = CROWD.tape
    for (let i = 0; i < CROWD.tapes; i++) here(s - tapeHalf + (i + 0.5) * CROWD.tapeLength, tape, 'Tape')
    if (rough || hash2(n, 64) > 0.6) here(s + tapeHalf + 0.6, tape + 0.3, crowd.marshal, (hash2(n, 65) - 0.5) * 0.8)
    if (hash2(n, 66) > 0.6) here(s - tapeHalf - 0.5, tape + 0.4, 'Camera', 0.5)
    const [few, many] = CROWD.people
    const count = Math.round((few + hash2(n, 67) * (many - few)) * (rough ? 1 : 0.55) * Math.min(1, 0.4 + o.cover * 0.7))
    // Shoulder to shoulder along the tape, no two in the same spot.
    const gap = (tapeHalf * 2 - 1) / count
    for (let i = 0; i < count; i++) {
      const who = crowd.people[Math.floor(hash2(n * 7 + i, 68) * crowd.people.length)]!
      here(s - tapeHalf + 0.5 + (i + 0.2 + hash2(n * 7 + i, 69) * 0.6) * gap, tape + CROWD.behind + hash2(n * 7 + i, 70) * CROWD.deep, who, 0, 0.94 + hash2(n * 7 + i, 71) * 0.12)
    }
    const camp = crowd.camps[Math.floor(hash2(n, 72) * crowd.camps.length)]!
    const back = tape + CROWD.camp
    if (!camp.some(([, along, out]) => blocked(s + along, back + out, 1.5) || ground.at(s + along, back + out) < LAND.water + 0.3)) {
      for (const [piece, along, out, turn = 0, size = 1] of camp) here(s + along, back + out, piece, turn, size, 1, 0.05)
      clear.push(s, back, 7.5)
    }
    clear.push(s, tape + 1, tapeHalf + 1.5)
  }

  // The test loop's start line: the arch over the road, the timing hut, tire stacks, pennants and straw bales.
  if (o.loop && lap > 0) {
    for (let k = Math.floor(ground.from / lap); k * lap + START_LINE.arch <= ground.to; k++) {
      const s = k * lap + START_LINE.arch
      if (s < ground.from) continue
      const foot = Math.min(ground.at(s, 5.2), ground.at(s, -5.2))
      props.put('Arch', s - o.origin, foot - 0.03, 0)
      for (const side of [-1, 1]) {
        for (const ds of [-1.3, 1.3]) here(s + ds, side * 4.25, 'TireStack', ds + side)
      }
      here(s + 6, 9.4, 'Hut', Math.PI / 2, 1, 1, 0.1)
      clear.push(s + 6, 9.4, 4.5)
      for (let i = 1; i <= START_LINE.pennants; i++) here(s + i * START_LINE.pennantEvery, edge + 2.9, 'Pennant', 0, 1, 1, 0.05)
      // Bales on the far side only: on the near side they'd hide the wheels.
      for (const ds of [-7, -4.6, 12, 19]) here(s + ds, edge + 2.6, 'Bale', hash2(ds, 31) * 0.5 - 0.25)
    }
  }

  // --- The forest and the ground cover, from the tables. ---
  place.layers.forEach((layer, li) => {
    // Small things only near the camera; trees all the way into the haze.
    const small = layer.cell < 3.5
    const a0 = small ? o.from - 20 : ground.from
    const a1 = small ? o.to + 45 : ground.to
    const cellS = every(layer.cell)
    const perLap = lap > 0 ? Math.round(lap / cellS) : 0
    let total = 0
    for (const [, weight] of layer.pieces) total += weight
    const sides = layer.side === 'both' ? [-1, 1] : [layer.side === 'left' ? -1 : 1]
    for (const side of sides) {
      for (let j = Math.floor(layer.near / layer.cell); j * layer.cell < layer.far; j++) {
        for (let i = Math.floor(a0 / cellS); i * cellS < a1; i++) {
          const ci = perLap ? mod(i, perLap) : i
          // Three numbers that belong to this square of this layer.
          const key = j * 7.13 + side * 3.7 + li * 29.9
          const d = (j + hash2(ci, key + 1.1)) * layer.cell
          if (d < layer.near || d > layer.far) continue
          const s = (i + hash2(ci, key + 2.3)) * cellS
          const z = side * d
          const u = (d - layer.near) / (layer.far - layer.near)
          let chance = (layer.chance + (layer.chanceFar - layer.chance) * u) * o.cover
          if (layer.wood) chance *= 0.1 + 0.9 * wood(land, s, z)
          if (hash2(ci, key + 3.9) > chance) continue
          // Lake ice has its own things on it, and nothing else grows there this side of the far shore.
          const ice = onLake(land, s)
          if (layer.ice ? ice < 0.7 : ice > 0 && d < LAND.seam + LAKE_ICE.shore[1]) continue
          // Keep the cameras' view of the truck clear.
          if (layer.tall && side < 0 && d < o.lane) continue
          // Room for the power line and the wall on the right.
          if (layer.tall && side > 0 && d < 12.5 && (lineRuns(s) || place.lines.some((l, i) => runs(l, i, s)))) continue
          if (blocked(s, z)) continue
          const y = ground.at(s, z)
          const shore = y < LAND.water + 0.6
          if (layer.open ? !shore || y < LAND.water - 0.12 : y < LAND.water + 0.08) continue
          // Pick the piece by its weight.
          let pick = hash2(ci, key + 5.7) * total
          let piece = layer.pieces[0]![0]
          for (const [name, weight] of layer.pieces) {
            piece = name
            pick -= weight
            if (pick <= 0) break
          }
          const size = layer.scale[0] + (layer.scale[1] - layer.scale[0]) * hash2(ci, key + 7.1)
          // Trees sink their roots a little, so none floats on a slope.
          props.put(piece, s - o.origin, y - (small ? 0.02 : 0.12 * size), z, hash2(ci, key + 8.3) * Math.PI * 2, size, 0.86 + hash2(ci, key + 9.9) * 0.24)
        }
      }
    }
  })

  props.end(o.night)
  return poles
}
