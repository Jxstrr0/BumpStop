/**
 * The Blender-made trucks (plan PR 5), loaded and moved.
 *
 * `scripts/blender/make-trucks.py` builds two models per class (the full one,
 * and a lighter one for the Lite graphics tier) with every moving part as
 * its own named node (the list is at the top of that script). This file
 * loads the one the tier in play asks for and poses it from the ride sim's
 * numbers:
 *
 * - the body bounces, pitches and rolls,
 * - each wheel rides up and down on its own and spins with the distance,
 * - solid axles tilt as one wheel rises past the other,
 * - arms (wishbones, trailing arms, drive shafts, tie rods) swing to follow
 *   the wheels,
 * - each shock and spring stretches between its two mounts.
 *
 * A truck can carry more than one suspension layout at an end (the light
 * 4x4's beam axle or double wishbones, say). Each layout's parts sit in a
 * `Fit_frontSusp_<part>_Rig…` group that `fit()` shows or hides like any
 * bolt-on, and a layout with its own shock mounts names them after its parts
 * (`MountTop_FL_wishbone`); a corner with no such mounts uses the plain
 * `MountTop_FL` / `MountLow_FL`. A hidden axle doesn't tilt its hubs.
 *
 * Each model also holds every part a player can bolt on (dampers, bump
 * stops, bars, axles, wheels, tires, guards, spares, engine bits, frames,
 * leaf or coil springs), in nodes named `Fit_<slot>_<part>[-<part>]_<where>`.
 * `fit()` shows the build's own parts and hides the rest, so a swap on the
 * build screen shows on the truck.
 *
 * Coordinates are three.js's: X forward, Y up, Z to the truck's right. The
 * sim's "left side up" roll is a positive turn about X, and its "nose up"
 * pitch a positive turn about Z, so the numbers go straight in. Corners are
 * numbered like the sim's: 0 front left, 1 front right, 2 rear left,
 * 3 rear right.
 */
import * as THREE from 'three'
import type { ClassId } from '../data/classes'
import { ALWAYS_FITTED, SEE_THROUGH, type TruckLook } from '../data/graphics'
import { DENT_PLACES } from '../data/grime'
import { KITS } from '../data/kit'
import type { SlotId } from '../data/parts'
import type { TruckPaint } from '../data/livery'
import type { Grime } from '../sim/grime'
import { firstBody } from '../data/bodies'
import { loadGlb } from './glb'
import { grimeUniforms, setGrimeUniforms, type GrimeUniforms } from './grime'
import { decalCanvas, decalFonts, drawDecals, liveryUniforms, prepareLivery, setLiveryColours, type LiveryInfo, type LiveryUniforms } from './livery'
import { truckReflections } from './look'
import { paintMaterial } from './paint'
import { tierSettings } from './tiers'

const CORNERS = ['FL', 'FR', 'RL', 'RR'] as const

/** Where the truck is and how it sits, in the sim's numbers (metres and radians). */
export interface TruckPose {
  /** Body bounce from rest. */
  z: number
  /** Nose up. */
  pitch: number
  /** Left side up. */
  roll: number
  /** Each wheel's height from rest. */
  wheelZ: readonly number[]
  /** Distance driven, to spin the wheels. */
  distance: number
}

export const REST_POSE: TruckPose = { z: 0, pitch: 0, roll: 0, wheelZ: [0, 0, 0, 0], distance: 0 }

/**
 * How the build sits compared with the model, which is drawn at the stock
 * ride height: + means that end sits higher (stiffer springs, more preload).
 */
export interface Stance {
  front: number
  rear: number
  /** How far the load leans the body at rest (rad, + is left side up; weight and balance). Missing is level. */
  roll?: number
}

/** A pair of shock mounts: the plain ones, or one suspension layout's own. */
interface Mounts {
  top: THREE.Object3D
  low: THREE.Object3D
  /** Mount to mount at rest (m). */
  rest: number
  /** The suspension parts these are for; null for the plain ones. */
  parts: string[] | null
}

interface Shock {
  body: THREE.Object3D
  shaft: THREE.Object3D
  spring: THREE.Object3D
  /** Every pair of mounts at this corner, and the pair the fitted part uses. */
  mounts: Mounts[]
  active: Mounts
}

interface Arm {
  arm: THREE.Object3D
  end: THREE.Object3D
  /** Pivot to end at rest, in the arm's parent's space. */
  restDir: THREE.Vector3
}

/** True when a node and everything above it is shown (a hidden layout hides its arms and axle). */
function shown(o: THREE.Object3D): boolean {
  for (let n: THREE.Object3D | null = o; n; n = n.parent) if (!n.visible) return false
  return true
}

/** The part in each slot, as a build lists them (`TruckBuild.parts`). */
export type FittedParts = Readonly<Partial<Record<SlotId, string>>>

/** One entry per model file, so a class's full and lite models can both be loaded in one visit. */
const cache = new Map<string, Promise<THREE.Group>>()

/** Make one truck, once; a failed load (offline, say) doesn't stick. */
function loadOnce(name: string, make: () => Promise<THREE.Group>): Promise<THREE.Group> {
  let p = cache.get(name)
  if (!p) {
    p = make()
    cache.set(name, p)
    p.catch(() => cache.delete(name))
  }
  return p
}

/** Get a freshly loaded truck ready to copy. */
function prepared(scene: THREE.Group, cls: ClassId): THREE.Group {
  // Paint and metal need the world to mirror; the copies share these materials.
  truckReflections(scene)
  // Find the body paint, trim, stripe and number boards, for liveries (the copies share the marks).
  prepareLivery(scene, cls)
  return scene
}

/**
 * Load a class's model once per file; each call after that gets a fresh copy
 * to pose. The tier is read when a truck is loaded: a truck already on
 * screen keeps its model if the tier changes, and the next one loaded gets
 * the new tier's file.
 *
 * The offline copy always holds the lite models, and a full one only once
 * it's been seen (src/pwa/precache.ts). So if the full model can't be
 * fetched, the lite one stands in rather than showing no truck.
 */
async function loadScene(cls: ClassId, liteOnly: boolean, body: number): Promise<THREE.Group> {
  return (await loadShared(cls, liteOnly, body)).clone(true)
}

/** The shared, unposed model. If a file can't be fetched, the lite one stands in, then the class's first body. */
function loadShared(cls: ClassId, liteOnly: boolean, body: number): Promise<THREE.Group> {
  const full = !liteOnly && !tierSettings().liteModels
  return loadWithBody(cls, body, full ? '' : '-lite').catch((err: unknown) => {
    if (full) return loadShared(cls, true, body)
    if (body !== firstBody(cls)) return loadShared(cls, true, firstBody(cls))
    throw err
  })
}

/**
 * A class's truck wearing one of its bodies (src/data/bodies.ts). The first
 * body is in the truck's own file. A newer one is a small file holding just
 * the nodes it changes (the shell, and the bolt-ons that follow its shape):
 * they take the place of the truck's nodes of the same names.
 */
function loadWithBody(cls: ClassId, body: number, detail: '' | '-lite'): Promise<THREE.Group> {
  const truck = `truck-${cls}${detail}`
  if (body === firstBody(cls)) return loadOnce(truck, async () => prepared(await loadGlb(truck), cls))
  const file = `body-${cls}-${body}${detail}`
  return loadOnce(file, async () => {
    const [base, parts] = await Promise.all([loadWithBody(cls, firstBody(cls), detail), loadGlb(file)])
    const scene = base.clone(true)
    // The same paint, glass and lamps as the rest of the truck.
    const materials = new Map<string, THREE.Material>()
    scene.traverse((o) => {
      const m = (o as THREE.Mesh).material as THREE.Material | undefined
      if (m) materials.set(m.name, m)
    })
    for (const part of [...parts.children]) {
      const old = scene.getObjectByName(part.name)
      if (!old?.parent) continue
      old.parent.add(part)
      old.removeFromParent()
      part.traverse((o) => {
        const mesh = o as THREE.Mesh
        if (mesh.isMesh) mesh.material = materials.get((mesh.material as THREE.Material).name) ?? mesh.material
      })
    }
    return prepared(scene, cls)
  })
}

/**
 * Fetch and unpack a class's model for the tier in play without making a
 * copy, so the first 3D view to need it has it at once (`preload.ts`).
 */
export async function preloadTruck(cls: ClassId, body: number): Promise<void> {
  await loadShared(cls, false, body)
}

const DOWN = new THREE.Vector3(0, -1, 0)
const UP = new THREE.Vector3(0, 1, 0)
const SPIN_AXIS = new THREE.Vector3(0, 0, 1)

export class TruckModel {
  readonly root: THREE.Group
  readonly cls: ClassId
  /** Which of the class's bodies it wears. */
  readonly year: number
  /** Tire radius (m). */
  readonly radius: number
  /** Front and rear axle positions along X, and the track (m). */
  readonly frontX: number
  readonly rearX: number
  readonly track: number
  stance: Stance = { front: 0, rear: 0 }

  private body: THREE.Object3D
  private hubs: THREE.Object3D[]
  private hubRest: THREE.Vector3[]
  private wheels: THREE.Object3D[]
  private wheelRest: THREE.Quaternion[]
  private shocks: Shock[]
  private arms: Arm[] = []
  private axles: { node: THREE.Object3D; left: number; right: number }[]
  /** Every bolt-on part in the model, and the slot and part ids that show it. */
  private fits: { node: THREE.Object3D; slot: string; parts: string[] }[] = []
  /** The bolt-on nodes the build has fitted (shown unless X-ray takes the body off). */
  private fitted = new Set<THREE.Object3D>()
  /** Corners whose wheel has been made to look broken, and how. */
  private broken = new Map<number, 'flat' | 'flop' | 'mount'>()
  /** Materials this copy made for itself (a ghost truck's, or its grimy paint), freed with it. */
  private owned: THREE.Material[] = []
  /** The grimy paint's shader values, once the truck has been given any grime (`setGrime`). */
  private grimeU: GrimeUniforms | null = null
  /** The livery's shader values, once the truck has been given a livery (`setPaint`). */
  private liveryU: LiveryUniforms | null = null
  /** The livery's stickers: their picture, and what it was drawn from. */
  private decal: { canvas: HTMLCanvasElement; texture: THREE.CanvasTexture } | null = null
  private paint: TruckPaint | null = null
  /** Each mesh's shared material(s), from before this copy gave it its own paint (`repaint`). */
  private shared = new Map<THREE.Mesh, THREE.Material | THREE.Material[]>()
  /** This copy's own paint materials, swapped in by `repaint`. */
  private painted: THREE.Material[] = []
  /** Truck, X-ray or Both (`setLook`). */
  private look: TruckLook = 'truck'
  /** A see-through ghost truck (`ghostly`): its body only ever comes off, it's see-through already. */
  private ghost = false
  /** The body's nodes that X-ray takes off: the shell, and the bolt-ons on it (`SEE_THROUGH.bodySlots`). */
  private shell: THREE.Object3D[] = []
  /** Every mesh of the body, with the material it's drawn with as solid, while Both has it see-through. */
  private bodyMeshes: THREE.Mesh[] = []
  private solid = new Map<THREE.Mesh, THREE.Material | THREE.Material[]>()
  /** This copy's see-through materials for Both, one per solid one, made the first time. */
  private clear = new Map<THREE.Material, THREE.Material>()

  /**
   * `year` is which of the class's bodies it wears (src/data/bodies.ts).
   * `lite` always takes the lighter model, whatever the tier (a rival truck
   * on a stage: it's only on screen for a moment).
   */
  static async load(cls: ClassId, year: number, lite = false): Promise<TruckModel> {
    return new TruckModel(cls, year, await loadScene(cls, lite, year))
  }

  private constructor(cls: ClassId, year: number, scene: THREE.Group) {
    this.cls = cls
    this.year = year
    this.root = scene
    const find = (name: string): THREE.Object3D => {
      const o = scene.getObjectByName(name)
      if (!o) throw new Error(`Truck model ${cls} has no ${name}`)
      return o
    }
    this.body = find('Body')
    this.hubs = CORNERS.map((c) => find(`Hub_${c}`))
    this.hubRest = this.hubs.map((h) => h.position.clone())
    this.wheels = CORNERS.map((c) => find(`Wheel_${c}`))
    this.wheelRest = this.wheels.map((w) => w.quaternion.clone())
    this.radius = this.hubRest[0]!.y
    this.frontX = this.hubRest[0]!.x
    this.rearX = this.hubRest[2]!.x
    this.track = this.hubRest[1]!.z - this.hubRest[0]!.z

    scene.updateMatrixWorld(true)
    const world = (o: THREE.Object3D) => o.getWorldPosition(new THREE.Vector3())
    // Shock mounts: MountTop_FL, or MountTop_FL_<part>[-<part>] for one layout's own.
    const tops = new Map<string, THREE.Object3D>()
    const lows = new Map<string, THREE.Object3D>()
    // Arms: Arm_FL_<what>, each pointing at its ArmEnd_FL_<what> on the hub.
    // A solid axle's prop shaft is two more (Arm_F_Prop on the body, pointing
    // at the axle, and Arm_F_PropSlip on the axle, pointing back at the body).
    const armNodes: THREE.Object3D[] = []
    scene.traverse((o) => {
      const m = /^Mount(Top|Low)_(FL|FR|RL|RR)(?:_([A-Za-z0-9-]+))?$/.exec(o.name)
      if (m) (m[1] === 'Top' ? tops : lows).set(`${m[2]}|${m[3] ?? ''}`, o)
      if (/^Arm_(FL|FR|RL|RR|F|R)(_\w+)?$/.test(o.name)) armNodes.push(o)
    })
    this.shocks = CORNERS.map((c) => {
      const mounts: Mounts[] = []
      for (const [key, top] of tops) {
        const [corner, tag] = key.split('|') as [string, string]
        const low = lows.get(key)
        if (corner !== c || !low) continue
        mounts.push({ top, low, rest: world(top).distanceTo(world(low)), parts: tag ? tag.split('-') : null })
      }
      const plain = mounts.find((m) => m.parts === null)
      if (!plain) throw new Error(`Truck model ${cls} has no MountTop_${c}`)
      return { body: find(`ShockBody_${c}`), shaft: find(`ShockShaft_${c}`), spring: find(`Spring_${c}`), mounts, active: plain }
    })
    for (const arm of armNodes) {
      const end = scene.getObjectByName(arm.name.replace(/^Arm_/, 'ArmEnd_'))
      if (!end || !arm.parent) continue
      const restDir = arm.parent.worldToLocal(world(end)).sub(arm.position).normalize()
      this.arms.push({ arm, end, restDir })
    }
    this.axles = []
    for (const [key, left, right] of [['F', 0, 1], ['R', 2, 3]] as const) {
      const node = scene.getObjectByName(`Axle_${key}`)
      if (node) this.axles.push({ node, left, right })
    }
    scene.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) {
        o.castShadow = true
        o.receiveShadow = true
      }
      // Fit_<slot>_<part>[-<part>...]_<where>, as the Blender script names them.
      const m = /^Fit_([A-Za-z]+)_([A-Za-z0-9-]+)/.exec(o.name)
      if (m) this.fits.push({ node: o, slot: m[1]!, parts: m[2]!.split('-') })
    })
    this.shell.push(find('BodyShell'))
    const bodySlots: readonly string[] = SEE_THROUGH.bodySlots
    for (const f of this.fits) if (bodySlots.includes(f.slot)) this.shell.push(f.node)
    for (const n of this.shell) {
      n.traverse((o) => {
        if ((o as THREE.Mesh).isMesh) this.bodyMeshes.push(o as THREE.Mesh)
      })
    }
    this.fit(KITS[cls].stock.parts)
  }

  /** Show the build's own parts and hide the rest, and hang the shocks on the suspension's own mounts. */
  fit(parts: FittedParts): void {
    for (const f of this.fits) {
      // A build slot's own part, or the lamps and spares every truck carries (`ALWAYS_FITTED`).
      const part = parts[f.slot as SlotId] ?? ALWAYS_FITTED[f.slot]
      f.node.visible = part !== undefined && f.parts.includes(part)
    }
    this.fitted = new Set(this.fits.filter((f) => f.node.visible).map((f) => f.node))
    this.showBody()
    this.shocks.forEach((s, i) => {
      const susp = parts[i < 2 ? 'frontSusp' : 'rearSusp']
      const own = susp === undefined ? undefined : s.mounts.find((m) => m.parts?.includes(susp))
      s.active = own ?? s.mounts.find((m) => m.parts === null)!
    })
  }

  /** Hang something on the body so it moves with it (the night lamps' lights, `lamps.ts`). */
  attach(o: THREE.Object3D): void {
    this.body.add(o)
  }

  /** The body's bounds in its own space, as it sits at rest: nose, tail, floor and roof (m). */
  bodyBounds(): THREE.Box3 {
    this.root.updateMatrixWorld(true)
    const box = new THREE.Box3().setFromObject(this.body)
    return box.applyMatrix4(this.body.matrixWorld.clone().invert())
  }

  /** Overall length (m), for framing the camera. */
  get length(): number {
    return this.frontX - this.rearX + this.radius * 4
  }

  /** Make a corner look broken, for the slow-motion replay; `null` puts every corner back. */
  breakCorner(corner: number | null, how: 'flat' | 'flop' | 'mount' = 'flop'): void {
    if (corner === null) this.broken.clear()
    else this.broken.set(corner, how)
  }

  /** Where a corner's wheel is now, in world space. */
  cornerPosition(corner: number, out = new THREE.Vector3()): THREE.Vector3 {
    return (this.hubs[corner] ?? this.body).getWorldPosition(out)
  }

  pose(p: TruckPose): void {
    const a = this.frontX
    const b = -this.rearX
    const { front, rear } = this.stance
    // The stance lifts each end; in between it's a straight line.
    const lift = (front * b + rear * a) / (a + b)
    const tilt = (front - rear) / (a + b)
    this.body.position.y = p.z + lift
    this.body.rotation.set(p.roll + (this.stance.roll ?? 0), 0, p.pitch + tilt, 'ZXY')

    for (let i = 0; i < 4; i++) {
      const hub = this.hubs[i]!
      const rest = this.hubRest[i]!
      hub.position.set(rest.x, rest.y + (p.wheelZ[i] ?? 0), rest.z)
      hub.rotation.set(0, 0, 0)
      hub.scale.set(1, 1, 1)
      // Spin about the hub's own axle; a flopped wheel (snapped axle) leans out.
      const spin = new THREE.Quaternion().setFromAxisAngle(SPIN_AXIS, -p.distance / this.radius)
      this.wheels[i]!.quaternion.copy(spin).multiply(this.wheelRest[i]!)
    }
    // Solid axles: both hubs tilt with the beam (not when the build has independent arms there).
    for (const ax of this.axles) {
      if (!shown(ax.node)) continue
      const l = this.hubs[ax.left]!
      const r = this.hubs[ax.right]!
      const angle = Math.atan2(l.position.y - r.position.y, this.track)
      ax.node.position.y = (l.position.y + r.position.y) / 2
      ax.node.rotation.x = angle
      l.rotation.x = angle
      r.rotation.x = angle
    }
    for (const [corner, how] of this.broken) {
      const hub = this.hubs[corner]!
      const side = corner % 2 === 0 ? -1 : 1
      if (how === 'flop') hub.rotation.x += side * 0.35
      // A cut tire: the wheel drops onto the squashed rubber.
      if (how === 'flat') {
        hub.position.y -= this.radius * 0.12
        hub.scale.set(1, 0.84, 1)
      }
    }

    // Arms first: some layouts hang the shock's bottom on an arm. `getWorldPosition` and `worldToLocal`
    // work out the places they need, up through the parents; drawing works out the whole truck's, once.
    const end = new THREE.Vector3()
    for (const a of this.arms) {
      if (!shown(a.arm)) continue
      a.arm.parent!.worldToLocal(a.end.getWorldPosition(end))
      a.arm.quaternion.setFromUnitVectors(a.restDir, end.sub(a.arm.position).normalize())
    }

    const top = new THREE.Vector3()
    const low = new THREE.Vector3()
    const dir = new THREE.Vector3()
    for (let i = 0; i < 4; i++) {
      const s = this.shocks[i]!
      const m = s.active
      // Mount positions in the model's own space (the root may sit anywhere in the scene).
      this.root.worldToLocal(m.top.getWorldPosition(top))
      this.root.worldToLocal(m.low.getWorldPosition(low))
      if (this.broken.get(i) === 'mount') top.y -= 0.12 * (this.radius / 0.4)
      dir.subVectors(low, top)
      const length = dir.length()
      dir.divideScalar(length || 1)
      s.body.position.copy(top)
      s.body.quaternion.setFromUnitVectors(DOWN, dir)
      s.spring.position.copy(top)
      s.spring.quaternion.copy(s.body.quaternion)
      s.spring.scale.set(1, length / m.rest, 1)
      s.shaft.position.copy(low)
      s.shaft.quaternion.setFromUnitVectors(UP, dir.negate())
    }
  }

  /**
   * Show mud, dust, snow, chips and dents (damage you can see, Kelbo, 27
   * November 2026; `src/sim/grime.ts` works out how much). `null` is a clean
   * truck. The first call gives this copy its own grimy paint (two copies
   * of the shared material: one for the body, one whose pattern turns with
   * the wheels), so the draw calls stay the same; the Lite tier's is simpler.
   * The shocks and springs stay clean, so the suspension is always easy to see.
   */
  setGrime(g: Grime | null): void {
    if (!g) {
      if (this.grimeU) setGrimeUniforms(this.grimeU, { mud: 0, dust: 0, snow: 0, chips: 0, wet: 0, season: 'summer', dents: [] }, [])
      return
    }
    if (!this.grimeU) {
      this.grimeU = grimeUniforms()
      this.grimeU.uGrimeShape.value.set(this.radius, this.frontX, this.rearX, this.track / 2)
      this.repaint()
    }
    const u = this.grimeU
    const r = this.radius
    const wheelbase = this.frontX - this.rearX
    const places = DENT_PLACES[this.cls]
    const dents = g.dents.map((d) => {
      if (d.where === 'nose') {
        // The front corner on the left, the side the cameras see.
        return { centre: new THREE.Vector3(this.frontX + r * 1.5, r * 2.3, -this.track * 0.45), radius: r * 1.1, across: 1, amount: d.amount }
      }
      if (d.where.startsWith('arch')) {
        const hub = this.hubRest[Number(d.where.slice(4))]!
        return { centre: new THREE.Vector3(hub.x, r * 2.5, hub.z * 1.1), radius: r * 1.0, across: 0.6, amount: d.amount }
      }
      const p = places[d.where as keyof typeof places]
      return { centre: new THREE.Vector3(this.rearX + p.x * wheelbase, p.y * r, 0), radius: r * 0.8, across: 1, amount: d.amount }
    })
    setGrimeUniforms(u, g, dents)
  }

  /**
   * A livery (Kelbo picked them, 29 November 2026): the truck's body, trim
   * and stripe colours, its race number and its stickers (`TruckPaint`, from
   * `src/sim/livery.ts`). `null` puts the factory colours back. The first
   * livery gives this copy its own paint, like grime does; after that a new
   * one only changes the colours and redraws the stickers.
   */
  setPaint(p: TruckPaint | null): void {
    if (!p && !this.liveryU) return
    if (!this.liveryU) {
      this.liveryU = liveryUniforms(this.cls)
      this.repaint()
    }
    this.paint = p
    const u = this.liveryU
    if (!p) {
      // The factory colours: each slot back to the colour it was baked with, and no stickers.
      for (let i = 0; i < 3; i++) u.uLiveryColour.value[i]!.copy(u.uLiveryBaked.value[i]!)
      u.uDecalOn.value = 0
      return
    }
    setLiveryColours(u, p)
    this.drawStickers()
    // The sticker font may still be on its way: draw them again once it's here.
    void decalFonts().then(() => {
      if (this.paint === p) this.drawStickers()
    })
  }

  private drawStickers(): void {
    const p = this.paint
    const u = this.liveryU
    if (!p || !u) return
    if (!this.decal) {
      const canvas = decalCanvas()
      const texture = new THREE.CanvasTexture(canvas)
      texture.colorSpace = THREE.SRGBColorSpace
      texture.anisotropy = 4
      this.decal = { canvas, texture }
    }
    const info = this.root.userData.livery as LiveryInfo | undefined
    drawDecals(this.decal.canvas, p, this.cls, info?.boards ?? { right: null, left: null })
    this.decal.texture.needsUpdate = true
    u.uDecal.value = this.decal.texture
    u.uDecalOn.value = 1
  }

  /**
   * Give this copy its own paint materials (`paint.ts`), with whatever it
   * has so far: a livery, grime, or both. Two copies of the shared material
   * (the body's, and the wheels', whose grime turns with them), so the draw
   * calls stay the same. Run again when the second of the two arrives.
   */
  private repaint(): void {
    // The new paint goes on the solid body; Both makes its see-through copy afterwards.
    const look = this.look
    this.setLook('truck')
    for (const [mesh, m] of this.shared) mesh.material = m
    for (const m of this.painted) {
      const clear = this.clear.get(m)
      if (clear) {
        clear.dispose()
        this.clear.delete(m)
        this.owned = this.owned.filter((o) => o !== clear)
      }
      m.dispose()
    }
    this.owned = this.owned.filter((o) => !this.painted.includes(o))
    this.painted = []
    const lite = !tierSettings().grimeDetail
    const spinning = new Set<THREE.Object3D>()
    for (const w of this.wheels) w.traverse((o) => spinning.add(o))
    // The suspension is the show (Kelbo's rule): shocks and springs keep their clean paint, so they stay easy to see.
    const clean = new Set<THREE.Object3D>()
    for (const sh of this.shocks) for (const n of [sh.body, sh.shaft, sh.spring]) n.traverse((o) => clean.add(o))
    const made = new Map<string, THREE.Material>()
    const own = (m: THREE.Material, spin: boolean): THREE.Material => {
      if (m.name !== 'Truck' || !(m instanceof THREE.MeshStandardMaterial)) return m
      const key = `${m.uuid}|${spin}`
      let c = made.get(key)
      if (!c) {
        c = paintMaterial(m, { livery: this.liveryU, grime: this.grimeU, spin, lite })
        made.set(key, c)
        this.painted.push(c)
        this.owned.push(c)
      }
      return c
    }
    // The grime works in the body's own space, read just before each draw (after three.js has moved everything for the frame).
    const body = this.body
    const u = this.grimeU
    const follow = u ? () => { u.uGrimeSpace.value.copy(body.matrixWorld).invert() } : null
    this.root.traverse((o) => {
      const mesh = o as THREE.Mesh
      if (!mesh.isMesh || clean.has(mesh)) return
      const spin = spinning.has(mesh)
      const before = this.shared.get(mesh) ?? mesh.material
      const after = Array.isArray(before) ? before.map((m) => own(m, spin)) : own(before, spin)
      if (after === before) return
      this.shared.set(mesh, before)
      mesh.material = after
      if (follow) mesh.onBeforeRender = follow
    })
    this.setLook(look)
  }

  /**
   * Truck, X-ray or Both (Kelbo asked, 27 November 2026). X-ray takes the
   * body off (the shell and the bolt-ons on it, `SEE_THROUGH.bodySlots`), so
   * the frame, the engine and gearbox (`Driveline`) and the suspension stand
   * on their own. Both keeps the body as a faint see-through skin over them:
   * this copy's own clear materials (the shared ones are left alone), with
   * no shadow, so the sun still lights what's under it. A ghost truck only
   * loses its body in X-ray; it's see-through already.
   */
  setLook(look: TruckLook): void {
    if (look === this.look) return
    this.look = look
    this.showBody()
    const seeThrough = look === 'both' && !this.ghost
    for (const mesh of this.bodyMeshes) {
      if (seeThrough && !this.solid.has(mesh)) {
        this.solid.set(mesh, mesh.material)
        mesh.material = Array.isArray(mesh.material) ? mesh.material.map((m) => this.clearOf(m)) : this.clearOf(mesh.material)
        mesh.castShadow = false
      } else if (!seeThrough && this.solid.has(mesh)) {
        mesh.material = this.solid.get(mesh)!
        this.solid.delete(mesh)
        mesh.castShadow = !this.ghost
      }
    }
  }

  /** The body's nodes shown or hidden for the look: X-ray takes them off, a bolt-on shows only if it's fitted. */
  private showBody(): void {
    const off = this.look === 'xray'
    for (const n of this.shell) n.visible = !off && (n.name === 'BodyShell' || this.fitted.has(n))
  }

  /** A see-through copy of one of the body's materials, for Both. */
  private clearOf(m: THREE.Material): THREE.Material {
    let c = this.clear.get(m)
    if (!c) {
      c = m.clone()
      // A painted copy keeps its livery and grime under the see-through skin.
      c.onBeforeCompile = m.onBeforeCompile
      c.customProgramCacheKey = m.customProgramCacheKey
      c.name = `${m.name}SeeThrough`
      c.transparent = true
      c.opacity = m.name === 'Glass' ? SEE_THROUGH.glassOpacity : SEE_THROUGH.opacity
      c.depthWrite = false
      this.clear.set(m, c)
      this.owned.push(c)
    }
    return c
  }

  /**
   * Make this copy a see-through ghost truck: its own tinted, half-clear
   * materials (the real truck keeps its look) and no shadows. It's drawn
   * last and on top of everything, like an X-ray, because most of the time
   * it sits almost exactly where the real truck is and would be hidden
   * inside it otherwise.
   */
  ghostly(tint: THREE.Color, opacity: number, mix: number): void {
    this.setLook('truck')
    this.ghost = true
    const made = new Map<THREE.Material, THREE.Material>()
    const own = (m: THREE.Material): THREE.Material => {
      let c = made.get(m)
      if (!c) {
        c = m.clone()
        c.transparent = true
        c.opacity = opacity
        c.depthWrite = false
        c.depthTest = false
        const coloured = c as THREE.Material & { color?: THREE.Color }
        if (coloured.color instanceof THREE.Color) coloured.color.lerp(tint, mix)
        // The real truck's colours and finishes are painted on its meshes. A
        // ghost is one flat colour all over, so its copy ignores the paint.
        c.vertexColors = false
        if (c instanceof THREE.MeshStandardMaterial) {
          c.metalnessMap = null
          c.roughnessMap = null
          c.metalness = 0
          c.roughness = 0.6
          c.envMap = null
        }
        made.set(m, c)
        this.owned.push(c)
      }
      return c
    }
    this.root.traverse((o) => {
      const mesh = o as THREE.Mesh
      if (!mesh.isMesh) return
      mesh.castShadow = false
      mesh.receiveShadow = false
      mesh.renderOrder = 10
      mesh.material = Array.isArray(mesh.material) ? mesh.material.map(own) : own(mesh.material)
    })
  }

  dispose(): void {
    // Geometry and materials are shared with the cached original, so only detach (and free a ghost's own materials).
    this.root.removeFromParent()
    for (const m of this.owned) m.dispose()
    this.owned = []
    this.decal?.texture.dispose()
    this.decal = null
  }
}
