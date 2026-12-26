/**
 * The test track in 3D (plan PR 5): the truck you built, driving the rig's
 * own road, with its suspension doing exactly what the ride sim says.
 *
 * The sim runs far faster than real time, so this view plays short clips of
 * it at true speed (`src/sim/poses.ts` keeps the last few seconds), cutting
 * to a new camera for each one like a TV feed. When something breaks, the
 * last seconds play again in slow motion while the camera closes in on the
 * part that let go, and the break shows: a flat tire, a wheel flopping on a
 * snapped axle, a shock torn off its mount, smoke off a cooked damper, a
 * jolt for a bottom-out or a cracked frame.
 *
 * On the shaker rig the truck stands on four hydraulic posts in the team's
 * workshop.
 *
 * Round the road is Birchland (the scenery pass): the land from
 * `terrain.ts`, the forest and roadside from `scenery.ts`, and the sky from
 * `sky.ts`. A rig's loop has a start line; a raid stage doesn't.
 *
 * A ghost truck (your best run, or a friend's) can drive the loop with you:
 * a pale, see-through copy posed from its own clip of the same moments.
 * When it has broken it stays where it stopped, so you drive away from it.
 *
 * With reduced motion the camera holds one side-on view and never shakes or
 * swoops; the truck still moves as the sim says.
 *
 * Rivals on stage (29 November 2026): a raid stage's clip can show a rival
 * truck where your truck met one on the road (`src/sim/encounters.ts`):
 * one you catch and pass (or rub doors with), one that catches you, or one
 * stopped with trouble at the roadside. It's the lighter model, in its
 * team's colours (its livery, `TruckModel.setPaint`), throwing its own dust. It always
 * keeps to the right, away from the cameras' side, and rides the road the
 * way your truck rode the same stretch. Where it stands is
 * `src/render/rivalPlace.ts`.
 *
 * The swing-around camera (v1.19): a drag on the picture hands the camera
 * to the player (`swingStart`/`swingSet`). It keeps following the truck
 * from wherever they put it, clip after clip, until `swingEnd` gives it
 * back to the TV-style shots. It never goes into the forest on the right
 * or past the cameras' clear lane on the left (`SWING` in `graphics.ts`).
 *
 * A hill (`RunSetup.grade`, the hill climb): everything on the ground (the
 * road, the land, the scenery, the trucks and the dust) sits in one group,
 * `world`, tilted uphill in the direction of travel. The sky, the sun and
 * the camera stay level, so the road climbs away from a level horizon. The
 * shots are still worked out along the road, as on the flat, and turned
 * into the tilted world in `aim`.
 */
import * as THREE from 'three'
import { firstBody } from '../data/bodies'
import type { ClassId } from '../data/classes'
import { PHOTO_LIFT, SWING, TRACK_CAMERA, type TruckLook } from '../data/graphics'
import { LAND, LAND_COLOUR, SHAKER_FLOOR } from '../data/scenery'
import type { FailureKind } from '../data/wear'
import { WEATHER_LOOK, type WeatherId } from '../data/weather'
import type { TruckPaint } from '../data/livery'
import type { Grime } from '../sim/grime'
import type { Profile } from '../sim/ground'
import type { Pose } from '../sim/poses'
import { GHOST_LOOK } from '../data/rigs'
import { RIVAL_SHOW } from '../data/rivalShow'
import type { EncounterKind } from '../sim/encounters'
import { rivalPlace } from './rivalPlace'
import { pixelRatioFor, trackFov } from './framing'
import { addLights, applyLook, applyTier, cssColour, isDark, makeRenderer, onLookChange } from './look'
import { TruckLamps, type NightLamps } from './lamps'
import { NIGHT_LOOK } from '../data/graphics'
import { Puffs } from './particles'
import type { Place } from '../data/places'
import { loadKit, plant, Props, Wires, type Kit } from './scenery'
import { Sky, SKY_RADIUS } from './sky'
import { buildGround, homePlace, placePieces, wholeRows, type Ground } from './terrain'
import { frameTime, onTierChange, tierSettings } from './tiers'
import { trackTexture } from './tracks'
import { TruckModel, type FittedParts, type Stance, type TruckPose } from './truckModel'

export interface BreakFocus {
  corner: number
  kind: FailureKind
}

/**
 * A moment in a jump ramp landing (`src/sim/landing.ts`), shown as the
 * replay passes it: a puff at the corner (amber on the bump stop, red for a
 * bottom-out, dust where the wheels touch) and `onMark` for the caption.
 * `t` is seconds into the run; `corner` 0 to 3, or -1 for the whole truck.
 */
export interface ClipMark {
  t: number
  kind: 'takeoff' | 'touch' | 'bumpStop' | 'bottom' | 'bounce'
  corner: number
}

export interface ClipOptions {
  /** Clip seconds per real second: 1 is true speed, 0.3 slow motion. */
  rate: number
  /** Start again from the top when it ends (the break replay does). */
  loop: boolean
  /** A slow-motion break replay: close in on this corner and show the break at the end. */
  focus?: BreakFocus | null
  /** Called when a clip that doesn't loop reaches its end. */
  onEnd?: () => void
  /** The ghost truck's poses over the same moments (it may have stopped earlier), or null for no ghost. */
  ghost?: readonly Pose[] | null
  /** What broke on the ghost, shown once it has stopped. */
  ghostBroken?: BreakFocus | null
  /** Hold the side-on shot (the jump ramp's landing replays). */
  side?: boolean
  /** The finish of a run that lasted: watch from where the truck pulls up as it comes through the arch. */
  finish?: boolean
  /** Moments to mark as the clip passes them, and who to tell. */
  marks?: readonly ClipMark[]
  onMark?: (mark: ClipMark) => void
  /** A live run shown as one unbroken shot instead of clips (the jump ramp, v1.28): see `ClipStream`. */
  stream?: ClipStream | null
  /** A rival truck met on the road in this clip (raid stages, with `RunSetup.rivals`), or null for none. */
  rival?: RivalShow | null
}

/** A rival truck in a clip: how you met it, how it looks, and who to tell when the two trucks come level. */
export interface RivalShow {
  kind: EncounterKind
  paint: TruckPaint
  parts: FittedParts
  stance: Stance
  /** A stopped truck: what broke on it (a flat tire, a flopped wheel, a torn mount, smoke off a cooked damper). */
  broken?: BreakFocus | null
  /** The moment the two trucks come level (for a rub, the moment the doors touch). */
  onLevel?: () => void
}

/**
 * One unbroken shot of a run as it happens (the jump ramp, v1.28, Kelbo
 * asked for it smoother and more continuous, 27 November 2026). The clip
 * handed to `play` is only the start: each frame the view asks for the
 * poses that have come in since, and plays a moment (`lead` seconds) behind
 * the newest, a touch quicker or slower to hold that gap, so it never
 * catches up and stops. The road is laid once for a whole lap: the land and
 * scenery come round the same every lap, so when the truck finishes a lap it
 * goes back to the start of the same strip and nothing on screen moves.
 */
export interface ClipStream {
  /** Your truck's poses newer than `after` (s into the run), oldest first. */
  more: (after: number) => readonly Pose[]
  /** The ghost's, the same way. */
  ghostMore?: (after: number) => readonly Pose[]
  /** What broke on the ghost, once it has. */
  ghostBroken?: () => BreakFocus | null
  /** How far behind the newest pose to play (s). */
  lead: number
}

export interface RunSetup {
  cls: ClassId
  stance: Stance
  /** The build's parts, so the truck on the track is the one you built. */
  parts: FittedParts
  /** The loop's road, one profile per piece; null for the shaker rig. */
  road: readonly Profile[] | null
  /** Front axle to rear axle (m). */
  wheelbase: number
  /** A ghost truck of the same class to race, or null. */
  ghost?: { stance: Stance; parts: FittedParts } | null
  /** The road is a rig's loop, driven lap after lap: it gets a start line, and the same scenery every lap. */
  loop?: boolean
  /** Mud, dust, snow and dents to show on the truck (a raid's); left out for a clean truck. */
  grime?: Grime | null
  /** The truck's livery: colours, race number and stickers (`src/sim/livery.ts`); left out for the factory paint. */
  paint?: TruckPaint | null
  /** The road climbs this much per metre (the hill climb): only the picture tilts, the ride sim is the same. Left out for flat. */
  grade?: number
  /** The country it's driven through (`src/data/places.ts`); left out for the test track's own. */
  place?: Place
  /** The bodies (`TruckPaint.bodyYear`) of the rival trucks its clips show (a raid stage): each is loaded, the lighter model. */
  rivals?: readonly number[]
}

/** Photo mode's camera and moment (plan PR 12). */
export interface PhotoControls {
  /** Where in the clip, 0 (its start) to 1 (its end). */
  moment: number
  /** The camera's way round the truck (radians; 0 is side-on from the left). */
  turn: number
  /** The camera's height, as an angle above the ground (radians). */
  lift: number
  /** Distance from the truck, as a share of where photo mode started (smaller is closer). */
  zoom: number
}

/** The swing-around camera: where the player has put it, round the middle of the truck. */
export interface SwingControls {
  /** The camera's way round the truck (radians; 0 is side-on from the left). */
  turn: number
  /** The camera's height, as an angle above the ground (radians). */
  lift: number
  /** Distance from the truck, as a share of `SWING.base` truck lengths (smaller is closer). */
  zoom: number
}

export interface TrackView {
  setRun(run: RunSetup): Promise<void>
  play(clip: readonly Pose[], o: ClipOptions): void
  /** Stop drawing until the next clip (the run was reset). */
  stop(): void
  /**
   * Photo mode (plan PR 12): freeze the clip where it is and hand the camera
   * to the player. Returns where it starts, or null when there's nothing on
   * screen. Clips asked for meanwhile wait until `photoEnd`.
   */
  photoStart(): PhotoControls | null
  photoSet(c: PhotoControls): void
  photoEnd(): void
  /**
   * The swing-around camera: take the camera from wherever the shot has it
   * (or carry on from where the player left it). Null when there's no truck yet.
   */
  swingStart(): SwingControls | null
  swingSet(c: SwingControls): void
  /** Back to the TV-style shots. */
  swingEnd(): void
  /** The sky for a raid's weather (the fog closes in and changes colour); 'clear' for a clear day. */
  setWeather(kind: WeatherId | 'clear'): void
  /** The truck's mud, dust, snow and dents as the raid goes on (`src/sim/grime.ts`); null for a clean truck. */
  setGrime(g: Grime | null): void
  /** Night (night stages, after 1.20): the dark, and the build's lamps lighting the road; null for daylight. */
  setNight(lamps: NightLamps | null): void
  /** Truck, X-ray or Both: the body as built, taken off, or see-through (v1.27). Ghost trucks follow it too. */
  setLook(look: TruckLook): void
  /** The view as it stands, drawn with its longer side `longSide` pixels and copied onto a plain canvas. */
  snapshot(longSide: number): HTMLCanvasElement | null
  dispose(): void
}


type Shot = 'side' | 'front' | 'chase' | 'wheel' | 'high' | 'finish'
const SHOTS: readonly Shot[] = ['side', 'front', 'chase', 'wheel', 'high']

/** The finish camera stands at least this far out from the middle of the road (m): clear of the arch's legs (5.2 m) and the tire stacks. */
const FINISH_SIDE = 7.5
/** Seconds a break holds on screen before the replay starts again. */
const HOLD = 1.8
/** Strip margins behind and ahead of the clip (m). */
const BEHIND = 30
const AHEAD = 60
/** A streamed lap's strip reaches this far past each end of the lap (m), so the wrap back to the start never shows. */
const STREAM_BEHIND = 60
const STREAM_AHEAD = 80

/** `a` brought into [0, n). */
const wrapInto = (a: number, n: number) => ((a % n) + n) % n

const smooth = (u: number) => {
  const v = Math.min(1, Math.max(0, u))
  return v * v * (3 - 2 * v)
}

/** The pose at time `t` (s into the run) in a clip, starting the search at `cursor`. Returns the pose and where it was found. */
function poseIn(list: readonly Pose[], cursor: number, t: number): { pose: Pose; cursor: number } {
  let k = cursor
  while (k < list.length - 2 && list[k + 1]!.t <= t) k++
  while (k > 0 && list[k]!.t > t) k--
  const a = list[k]!
  const b = list[Math.min(k + 1, list.length - 1)]!
  const span = b.t - a.t
  return { pose: lerpPose(a, b, span > 0 ? Math.min(1, Math.max(0, (t - a.t) / span)) : 0), cursor: k }
}

function lerpPose(a: Pose, b: Pose, u: number): Pose {
  const l = (p: number, q: number) => p + (q - p) * u
  return {
    t: l(a.t, b.t),
    distance: l(a.distance, b.distance),
    piece: u < 0.5 ? a.piece : b.piece,
    x: l(a.x, b.x),
    speed: l(a.speed, b.speed),
    ground: l(a.ground, b.ground),
    z: l(a.z, b.z),
    pitch: l(a.pitch, b.pitch),
    roll: l(a.roll, b.roll),
    wheelZ: [l(a.wheelZ[0], b.wheelZ[0]), l(a.wheelZ[1], b.wheelZ[1]), l(a.wheelZ[2], b.wheelZ[2]), l(a.wheelZ[3], b.wheelZ[3])],
  }
}

export function createTrackView(canvas: HTMLCanvasElement): TrackView {
  const renderer = makeRenderer(canvas)
  const scene = new THREE.Scene()
  // The far limit is past the sky's bowl.
  const camera = new THREE.PerspectiveCamera(TRACK_CAMERA.fov, 1, 0.1, SKY_RADIUS * 1.2)
  const lights = addLights(scene, 8)
  scene.fog = new THREE.Fog(0xffffff, 40, 140)
  // Everything on the ground, tilted uphill on a hill (see the top of the file).
  const world = new THREE.Group()
  scene.add(world)

  // Outdoors: the road strip and the land (rebuilt per clip), a lake's water, the scenery and the sky.
  const outdoors = new THREE.Group()
  // The tracks are seen along the road, nearly edge on: without this they blur to grey a few metres off.
  const tracks = trackTexture()
  tracks.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy())
  const roadMat = new THREE.MeshStandardMaterial({ vertexColors: true, map: tracks, roughness: 1, metalness: 0, flatShading: false })
  const strip = new THREE.Mesh(new THREE.BufferGeometry(), roadMat)
  strip.receiveShadow = true
  // The land is drawn in flat facets, like the trees and rocks standing on it.
  const landMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0, flatShading: true })
  const hills = new THREE.Mesh(new THREE.BufferGeometry(), landMat)
  const waterMat = new THREE.MeshStandardMaterial({ roughness: 0.18, metalness: 0 })
  const water = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), waterMat)
  water.rotation.x = -Math.PI / 2
  const sky = new Sky()
  const wires = new Wires()
  outdoors.add(strip, hills, water, wires.lines)
  // The sky stays level, out of the tilted world.
  scene.add(sky.group)
  world.add(outdoors)
  let ground: Ground | null = null
  // The scenery kit arrives a moment after the first truck does.
  let props: Props | null = null
  // The raids' own pieces (a second kit), once a raid has asked for them.
  let raidside = false

  // The shaker rig: the workshop, its floor, and four hydraulic posts with a pan under each wheel.
  const shop = new THREE.Group()
  const shopFloorMat = new THREE.MeshStandardMaterial({ roughness: 0.95 })
  const shopFloor = new THREE.Mesh(new THREE.PlaneGeometry(90, 90), shopFloorMat)
  shopFloor.rotation.x = -Math.PI / 2
  shopFloor.position.y = SHAKER_FLOOR
  shopFloor.receiveShadow = true
  shop.add(shopFloor)
  const shopMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, metalness: 0, side: THREE.DoubleSide })
  // Each post: a base bolted to the floor and a pan that follows the wheel.
  const posts = [0, 1, 2, 3].map(() => {
    const post = { base: new THREE.Group(), pan: new THREE.Group() }
    shop.add(post.base, post.pan)
    return post
  })
  world.add(shop)

  /** Build what's made from the scenery kit: the workshop, the posts, the far hills and the clouds. */
  function useKit(kit: Kit): void {
    if (props) return
    props = new Props(kit)
    outdoors.add(props.group)
    sky.setKit(kit)
    const room = kit.get('Shop')
    if (room) shop.add(new THREE.Mesh(room, shopMat))
    for (const post of posts) {
      for (const [name, into] of [['ShakerBase', post.base], ['ShakerPan', post.pan]] as const) {
        const g = kit.get(name)
        if (!g) continue
        const mesh = new THREE.Mesh(g, shopMat)
        mesh.castShadow = true
        mesh.receiveShadow = true
        into.add(mesh)
      }
    }
  }

  const dust = new Puffs(160, 0xc8b89a)
  const smoke = new Puffs(70, 0xe8e8e8)
  // The jump ramp's landing marks: amber on the bump stops, red for a bottom-out.
  const amber = new Puffs(40, 0xf0ae45)
  const red = new Puffs(40, 0xff5050)
  // A rival's dust: a cloud of its own, so yours never runs short.
  const rivalDust = new Puffs(320, 0xc8b89a)
  world.add(dust.points, smoke.points, amber.points, red.points, rivalDust.points)

  let truck: TruckModel | null = null
  // The ghost truck, and its clip of the same moments.
  let ghost: TruckModel | null = null
  let ghostClip: readonly Pose[] = []
  let ghostCursor = 0
  // The rival trucks this run may show, by body, the one in this clip (if any), and where it stands.
  const rivals = new Map<number, TruckModel>()
  let rival: TruckModel | null = null
  let rivalShow: RivalShow | null = null
  /** The two bodies' half-widths added together (m): how far apart their middles are when the doors touch. */
  let rivalWidth = 2
  /** A stopped rival's place on the strip (m). */
  let stoppedX = 0
  let rivalAhead: number | null = null
  let rivalCursor = 0
  let run: RunSetup | null = null
  let clip: readonly Pose[] = []
  // A streamed run (`ClipStream`): the clip and the ghost's grow as poses come in, and the lap the strip covers.
  let streamMine: Pose[] | null = null
  let streamGhost: Pose[] | null = null
  let streamLap = 0
  let lastTx = 0
  let opts: ClipOptions = { rate: 1, loop: false }
  let clipTime = 0
  let cursor = 0
  let origin = 0
  let holding = 0
  let ended = false
  let shotIndex = 0
  let shot: Shot = 'side'
  let shake = 0
  let broke = false
  let raf = 0
  let lastTime = 0
  let visible = true
  let ticket = 0
  // Photo mode: the player's camera, the distance it started at, and what to do once it ends.
  let photo: PhotoControls | null = null
  /** Truck, X-ray or Both, for every truck this view loads. */
  let truckLook: TruckLook = 'truck'
  let photoDistance = 1
  let waiting: { clip: readonly Pose[]; o: ClipOptions } | 'stop' | null = null
  // The swing-around camera, while the player has it.
  let swing: SwingControls | null = null
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)')

  // The raid's weather, if any: it sets the sky colour and how near the fog closes in.
  let weather: WeatherId | 'clear' = 'clear'
  // A night stage: the build's lamps, and their lights on the truck. Night looks dark whatever the phone's theme.
  let night: NightLamps | null = null
  let lamps: TruckLamps | null = null
  const darkNow = () => night !== null || isDark()
  /** Hang the lamps' lights on the truck as it is now (or take them off for daylight). */
  function fitLamps(): void {
    lamps?.dispose()
    lamps = night && truck ? new TruckLamps(truck, night) : null
  }

  function look(): void {
    applyLook(scene, lights)
    const dark = darkNow()
    // A pale northern sky by day; a deep blue one for night stages. Weather greys it, whitens it or browns it.
    const w = WEATHER_LOOK[weather]
    const place = run?.road ? run.place?.sky ?? null : null
    sky.setLook(weather, dark, place)
    const haze = sky.horizon(new THREE.Color())
    const fog = scene.fog as THREE.Fog
    fog.color.copy(haze)
    if (run && !run.road) {
      // Indoors on the shaker rig: no haze, and the workshop's own gloom past the open side.
      scene.background = cssColour('--panel-2', '#ece8dc').multiplyScalar(dark ? 0.5 : 0.8)
      fog.near = 200
      fog.far = 800
    } else {
      scene.background = haze
      fog.near = w.near
      fog.far = w.far
    }
    if (night) {
      // Night: only the moon, and the dark closes in past the lamps (sooner still in weather).
      lights.hemi.color.set(0x9fb4d8)
      lights.hemi.groundColor.set(0x2a2a30)
      lights.hemi.intensity = 0.9 * NIGHT_LOOK.moon
      lights.sun.color.set(0xc8d6ff)
      lights.sun.intensity = 1.1 * NIGHT_LOOK.moon
      fog.color.setHex(NIGHT_LOOK.fog).lerp(haze, weather === 'clear' ? 0 : 0.25)
      fog.near = Math.min(w.near, NIGHT_LOOK.fogNear)
      fog.far = Math.min(w.far, NIGHT_LOOK.fogFar)
      if (run?.road) scene.background = fog.color.clone()
    }
    if (place && !dark && weather === 'clear') {
      // The place's own daylight.
      lights.hemi.intensity = place.sky
      lights.hemi.groundColor.set(place.bounce)
      lights.sun.color.set(place.sun.colour)
      lights.sun.intensity = place.sun.power
    }
    // Still water takes the colour of the sky above it.
    waterMat.color.setHex(dark ? LAND_COLOUR.waterNight : run?.place?.colours.water ?? LAND_COLOUR.water).lerp(sky.zenith(new THREE.Color()), 0.3)
    shopFloorMat.color.copy(cssColour('--panel-2', '#ece8dc'))
    // The workshop's lights are dimmer on a night stage.
    shopMat.color.setScalar(dark ? 0.5 : 1)
    dustColour()
    smoke.setColour(dark ? 0x9a9a9a : 0xeeeeee)
    if (clip.length) buildStrip()
  }
  /** Dust off gravel; a white spray off snow and ice. */
  function dustColour(): void {
    const snow = !!run?.road && placeOf(run).winter
    const c = darkNow() ? (snow ? 0x8e99a8 : 0x6b6457) : (snow ? 0xf2f5f8 : 0xc8b89a)
    dust.setColour(c)
    // The cloud off a truck ahead is a shade darker than your own dust, so it reads against the pale road by day.
    rivalDust.setColour(new THREE.Color(c).multiplyScalar(darkNow() ? 1 : 0.86))
  }
  const stopLook = onLookChange(() => {
    look()
    if (!raf) draw(0)
  })

  /** The country a run is driven through. */
  function placeOf(r: RunSetup): Place {
    return r.place ?? homePlace(r.road ?? [])
  }

  /** Fit the lens to a picture this shape: a tall one (full page on a phone) opens it up. */
  function frame(aspect: number): void {
    camera.aspect = aspect
    camera.fov = trackFov(aspect)
    camera.updateProjectionMatrix()
  }

  function resize(): void {
    const w = canvas.clientWidth
    const h = canvas.clientHeight
    if (w === 0 || h === 0) return
    // A very big canvas (full page on a computer) is drawn a little softer to stay smooth.
    const tier = tierSettings()
    const ratio = pixelRatioFor(w, h, window.devicePixelRatio, tier.pixelRatioCap, tier.maxPixels)
    if (renderer.getPixelRatio() !== ratio) renderer.setPixelRatio(ratio)
    renderer.setSize(w, h, false)
    frame(w / h)
  }

  /** Lay the road under this clip, with room behind and ahead for the camera. */
  function buildStrip(): void {
    if (!run || !clip.length || !truck) return
    const first = clip[0]!
    const last = clip[clip.length - 1]!
    origin = first.distance
    streamLap = 0
    const night = darkNow()
    if (!run.road) {
      outdoors.visible = false
      sky.group.visible = false
      shop.visible = true
      ground = null
      return
    }
    shop.visible = false
    outdoors.visible = true
    sky.group.visible = true
    const pieces = placePieces(run.road, run.wheelbase, first.piece, first.distance, first.x)
    // A loop's length: each piece's road overlaps the next by a wheelbase.
    const lap = run.loop ? run.road.reduce((sum, p) => sum + p.length - run!.wheelbase, 0) : 0
    // A streamed loop gets one strip for the whole lap and a bit past each end (`ClipStream`).
    if (opts.stream && lap > 0) streamLap = lap
    const { from, to } = streamLap > 0
      ? wholeRows(first.distance - STREAM_BEHIND, first.distance + streamLap + STREAM_AHEAD)
      : wholeRows(first.distance - BEHIND, last.distance + AHEAD)
    const tier = tierSettings()
    const place = placeOf(run)
    dustColour()
    strip.geometry.dispose()
    hills.geometry.dispose()
    ground = buildGround({ pieces, halfTrack: truck.track / 2, place, lap }, { from, to, origin, step: tier.roadStep, night })
    strip.geometry = ground.strip
    hills.geometry = ground.hills
    // One sheet of water under all the land: it shows wherever the land dips below it. Frozen over in winter.
    const far = LAND.columns[LAND.columns.length - 1]!
    water.scale.set(ground.to - ground.from, far * 2, 1)
    water.position.set((ground.from + ground.to) / 2 - origin, LAND.water, 0)
    waterMat.roughness = place.winter ? 0.7 : 0.18
    if (place.winter) waterMat.color.setHex(place.colours.ice ?? LAND_COLOUR.ice).multiplyScalar(night ? 0.45 : 1)
    if (props) {
      // Nothing tall between the cameras and the truck: the side-on camera stands 2.2 truck lengths out.
      const lane = 2.2 * truck.length + 4
      const poles = plant(props, ground, { from, to, origin, lane, cover: tier.cover, night, loop: !!run.loop, wheelbase: run.wheelbase })
      wires.set(poles, night)
    }
  }

  function poseAt(time: number): Pose {
    const found = poseIn(clip, cursor, clip[0]!.t + time)
    cursor = found.cursor
    return found.pose
  }

  /**
   * Put the ghost truck where its own clip says at this moment of the run
   * (`time` s into the clip). Once its clip runs out it has stopped: it
   * stays put, showing what broke, and drops out of the picture behind.
   */
  function placeGhost(time: number): void {
    const g = ghost
    if (!g) return
    if (!run?.road || ghostClip.length === 0 || clip.length === 0) {
      g.root.visible = false
      return
    }
    const t = clip[0]!.t + time
    const last = ghostClip[ghostClip.length - 1]!
    let p = last
    if (t < last.t) {
      const found = poseIn(ghostClip, ghostCursor, t)
      ghostCursor = found.cursor
      p = found.pose
    }
    let gx = p.distance - origin
    if (streamLap > 0 && ground) {
      // On a streamed lap, the ghost's place within the same lap, nearest your truck: ahead, or behind.
      const tx = truck?.root.position.x ?? 0
      gx -= streamLap * Math.round((gx - tx) / streamLap)
      g.root.visible = gx > ground.from - origin + 10 && gx < ground.to - origin - 10
    } else {
      g.root.visible = gx > -BEHIND * 0.8
    }
    if (!g.root.visible) return
    const broken = t >= last.t ? (opts.stream?.ghostBroken?.() ?? opts.ghostBroken) : null
    g.breakCorner(null)
    if (broken && broken.corner >= 0) {
      if (broken.kind === 'tire') g.breakCorner(broken.corner, 'flat')
      if (broken.kind === 'axle') g.breakCorner(broken.corner, 'flop')
      if (broken.kind === 'mount') g.breakCorner(broken.corner, 'mount')
    }
    g.root.position.set(gx, 0, 0)
    g.pose({ z: p.z, pitch: p.pitch, roll: p.roll, wheelZ: p.wheelZ, distance: p.distance })
  }

  /** The pose in the clip whose place along the road is nearest `distance` (m): how your truck rode that spot. */
  function poseAtDistance(distance: number): Pose {
    let k = Math.min(rivalCursor, clip.length - 1)
    while (k < clip.length - 1 && clip[k + 1]!.distance <= distance) k++
    while (k > 0 && clip[k]!.distance > distance) k--
    rivalCursor = k
    return clip[k]!
  }

  /**
   * Put the rival truck where the meeting has it `time` seconds into the
   * clip (after your truck has been placed), let off its dust (`dt` > 0
   * while playing) and say when the two come level.
   */
  function placeRival(time: number, dt: number): void {
    const r = rival
    if (!r) return
    const show = rivalShow
    if (!show || !truck || !run?.road || clip.length < 2) {
      r.root.visible = false
      return
    }
    const length = clipLength()
    const youX = truck.root.position.x
    const place = rivalPlace(show.kind, length > 0 ? time / length : 0, rivalWidth, truck.length, stoppedX - youX)
    const x = youX + place.ahead
    r.root.position.set(x, 0, place.right)
    r.root.visible = true
    const p = poseAtDistance(x + origin)
    const still = show.kind === 'stopped'
    r.pose(still
      ? { z: 0, pitch: 0, roll: place.roll, wheelZ: [0, 0, 0, 0], distance: 0 }
      : { z: p.z, pitch: p.pitch, roll: p.roll + place.roll, wheelZ: p.wheelZ, distance: x + origin })
    const before = rivalAhead
    rivalAhead = place.ahead
    if (dt <= 0 || before === null) return
    // Level: its middle goes past yours (either way).
    if ((before > 0) !== (place.ahead > 0)) {
      show.onLevel?.()
      if (show.kind === 'rub') rubbed()
    }
    const yours = clip[Math.min(cursor + 1, clip.length - 1)]!.speed
    const speed = still ? 0 : Math.max(0, yours + (place.ahead - before) / dt)
    if (speed > 2) emitWheelDust(r, rivalDust, speed, dt, RIVAL_SHOW.dust)
    if (still && show.broken?.kind === 'fade' && show.broken.corner >= 0 && Math.random() < dt * 12) {
      const c = cornerAt(r, show.broken.corner, focusPos)
      smoke.emit({
        x: c.x, y: c.y + r.radius * 0.7, z: c.z,
        vx: (Math.random() - 0.5) * 0.3, vy: 0.5 + Math.random() * 0.4, vz: (Math.random() - 0.5) * 0.3,
        life: 1.6 + Math.random(), size: r.radius * 0.5, grow: r.radius * 1.5, alpha: 0.5,
      })
    }
  }

  /** Half a truck's width where doors touch: its body's side, or the wheels on a truck whose wheels stick out past it (m). */
  function halfWidth(m: TruckModel): number {
    const box = m.bodyBounds()
    return Math.max(Math.abs(box.min.z), Math.abs(box.max.z), m.track / 2 + m.radius * 0.35)
  }

  /** The doors touch: a puff of dust between the trucks, and a small shake. */
  function rubbed(): void {
    if (!truck || !rival) return
    if (!reduced.matches) shake = Math.max(shake, 0.6)
    const x = truck.root.position.x
    const z = rival.root.position.z / 2
    for (let i = 0; i < 14; i++) {
      rivalDust.emit({
        x: x + (Math.random() - 0.5) * truck.length * 0.5, y: 0.4 + Math.random() * truck.radius * 2, z: z + (Math.random() - 0.5) * 0.3,
        vx: (Math.random() - 0.5) * 2, vy: 0.3 + Math.random() * 0.8, vz: (Math.random() - 0.5) * 1.5,
        life: 0.8 + Math.random() * 0.5, size: truck.radius * 0.5, grow: truck.radius * 1.2, alpha: 0.6,
      })
    }
  }

  function clipLength(): number {
    return clip.length > 1 ? clip[clip.length - 1]!.t - clip[0]!.t : 0
  }

  /** Where the camera sits for a shot, relative to the truck. */
  function shotCamera(s: Shot, tx: number, out: THREE.Vector3, target: THREE.Vector3): void {
    const t = truck!
    const L = t.length
    const R = t.radius
    target.set(tx + 0.1 * L, 1.7 * R, 0)
    switch (s) {
      case 'side': out.set(tx + 0.2 * L, 0.9 * R + 0.35 * L, -2.2 * L); break
      case 'front': out.set(tx + 1.7 * L, 1.8 * R, -1.15 * L); target.set(tx, 1.5 * R, 0); break
      case 'chase': out.set(tx - 2.2 * L, 0.65 * L, -0.6 * L); target.set(tx + 0.4 * L, 1.4 * R, 0); break
      case 'wheel':
        out.set(tx + t.frontX + 4.5 * R, 1.5 * R, -t.track / 2 - 6 * R)
        target.set(tx + t.frontX, 1.1 * R, -t.track / 2)
        break
      case 'high': out.set(tx - 0.4 * L, 1.6 * L, -1.5 * L); break
      case 'finish': {
        // A camera on the cameras' side of the road, four truck lengths ahead, looking back at it: the
        // truck comes through the arch towards it. As the truck brakes the camera eases to a stop just past
        // where the truck pulls up, so the run ends on the truck from the front, the arch behind it.
        // (d² / (d + lead) is about d − lead far off, and comes to rest smoothly at 0.)
        const stop = clip.length > 0 ? clip[clip.length - 1]!.distance - origin : tx
        const d = Math.max(0, stop - tx)
        const ease = 2.5 * L
        out.set(stop + 1.5 * L - (d * d) / (d + ease), 1.6 + 0.1 * L, -Math.max(1.35 * L, FINISH_SIDE))
        target.set(tx + 0.1 * L, 1.5 * R, 0)
        break
      }
    }
  }

  const camPos = new THREE.Vector3()
  const camTarget = new THREE.Vector3()
  const focusPos = new THREE.Vector3()
  const focusTarget = new THREE.Vector3()

  function placeCamera(tx: number, progress: number): void {
    if (!truck) return
    if (swing) {
      placeSwing(swing, tx, progress)
    } else {
      placeShot(tx, progress)
    }
    if (shake > 0 && !reduced.matches) {
      const k = shake * 0.06 * truck.radius
      camPos.x += Math.sin(performance.now() * 0.09) * k
      camPos.y += Math.sin(performance.now() * 0.13) * k
    }
    aim(tx)
  }

  /** The player's camera, following the truck. On a break replay it looks more and more at the corner that broke. */
  function placeSwing(c: SwingControls, tx: number, progress: number): void {
    const t = truck!
    photoTarget(tx, camTarget)
    const focus = opts.focus
    if (focus && focus.corner >= 0) {
      const corner = cornerAt(t, focus.corner, focusTarget)
      camTarget.lerp(corner, 0.6 * (reduced.matches ? 1 : smooth(progress * 1.25)))
    }
    orbit(c.turn, c.lift, swingBase() * c.zoom, camTarget, camPos)
  }

  /** The distance the swing camera stands at zoom 1 (m). */
  function swingBase(): number {
    return SWING.base * (truck?.length ?? 4)
  }

  const toward = new THREE.Vector3()
  /**
   * Put `out` at distance `d` from `target`, `turn` round and `lift` up, but
   * no further than the clear space round the truck: the road's verges
   * outdoors (the forest on the right, the cameras' lane on the left), the
   * workshop's walls and roof indoors. It comes in closer instead.
   */
  function orbit(turn: number, lift: number, d: number, target: THREE.Vector3, out: THREE.Vector3): void {
    const up = Math.min(PHOTO_LIFT.max, Math.max(PHOTO_LIFT.min, lift))
    toward.set(Math.sin(turn) * Math.cos(up), Math.sin(up), -Math.cos(turn) * Math.cos(up))
    let reach = d
    const limit = (dir: number, from: number, edge: number) => {
      if (dir > 1e-4) reach = Math.min(reach, (edge - from) / dir)
    }
    if (run && !run.road) {
      const box = SWING.shop
      limit(toward.x, target.x, box.xMax)
      limit(-toward.x, -target.x, -box.xMin)
      limit(toward.y, target.y, box.yMax)
      limit(toward.z, target.z, box.zMax)
    } else if (run && truck) {
      // The same lane `buildStrip` keeps clear of anything tall.
      const lane = 2.2 * truck.length + 4
      limit(toward.z, target.z, SWING.rightEdge)
      limit(-toward.z, -target.z, lane - SWING.leftSpare)
    }
    reach = Math.max(reach, (truck?.radius ?? 0.4) * 3)
    out.copy(target).addScaledVector(toward, reach)
    out.y = Math.max(0.15, out.y)
  }

  /** The TV-style shot for this clip, closing in on a break. */
  function placeShot(tx: number, progress: number): void {
    const t = truck!
    // The finish camera stands still, so it stays on with reduced motion too.
    shotCamera(reduced.matches && shot !== 'finish' ? 'side' : shot, tx, camPos, camTarget)
    const focus = opts.focus
    if (focus && focus.corner >= 0) {
      // Close in on the corner that broke, from its own side.
      const c = cornerAt(t, focus.corner, focusTarget)
      const out = focus.corner % 2 === 0 ? -1 : 1
      const R = t.radius
      focusPos.set(c.x + 3.4 * R, c.y + 1.6 * R, c.z + out * 5.6 * R)
      const u = reduced.matches ? 1 : smooth(progress * 1.25)
      camPos.lerp(focusPos, u)
      camTarget.lerp(c, u)
    } else if (focus) {
      // The frame: pull in on the whole truck.
      const u = reduced.matches ? 1 : smooth(progress * 1.25)
      shotCamera('side', tx, focusPos, focusTarget)
      focusPos.lerp(focusTarget, 0.35)
      camPos.lerp(focusPos, u)
    }
  }

  /** Point the camera from `camPos` at `camTarget`, keeping it above the ground, and bring the sun and sky along. */
  function aim(tx: number): void {
    if (ground) camPos.y = Math.max(camPos.y, ground.at(camPos.x + origin, camPos.z) + 0.3)
    // The shot is worked out along the road; on a hill it turns with the tilted world.
    world.updateMatrixWorld()
    camera.position.copy(world.localToWorld(aimPos.copy(camPos)))
    camera.lookAt(world.localToWorld(aimAt.copy(camTarget)))
    const sun = world.localToWorld(aimAt.set(tx, 0, 0))
    lights.sun.position.copy(sun).addScaledVector(sky.toSun, 19)
    lights.sun.target.position.copy(sun)
    sky.follow(camera.position)
  }
  /** A wheel hub's place along the road (before any tilt), where the puffs and the close-ups go. */
  function cornerAt(model: TruckModel, corner: number, out: THREE.Vector3): THREE.Vector3 {
    world.updateMatrixWorld()
    return world.worldToLocal(model.cornerPosition(corner, out))
  }
  const aimPos = new THREE.Vector3()
  const aimAt = new THREE.Vector3()

  /** The camera's place along the road (before the tilt): what photo mode and the swing camera start from. */
  function cameraOnRoad(): THREE.Vector3 {
    world.updateMatrixWorld()
    return world.worldToLocal(camera.position.clone())
  }

  /** Show the break itself, the moment it happens. */
  function showBreak(focus: BreakFocus): void {
    if (!truck || broke) return
    broke = true
    shake = 1
    const corner = focus.corner
    if (focus.kind === 'tire') truck.breakCorner(corner, 'flat')
    if (focus.kind === 'axle') truck.breakCorner(corner, 'flop')
    if (focus.kind === 'mount') truck.breakCorner(corner, 'mount')
    if (corner >= 0) {
      const c = cornerAt(truck, corner, new THREE.Vector3())
      const n = focus.kind === 'fade' ? 26 : 18
      for (let i = 0; i < n; i++) {
        const target = focus.kind === 'fade' ? smoke : dust
        target.emit({
          x: c.x + (Math.random() - 0.5) * 0.3, y: focus.kind === 'fade' ? c.y + truck.radius * 0.6 : 0.1, z: c.z,
          vx: (Math.random() - 0.5) * 2, vy: 0.6 + Math.random() * 1.4, vz: (Math.random() - 0.5) * 2,
          life: 1.6 + Math.random(), size: truck.radius * 0.9, grow: truck.radius * 1.4, alpha: 0.7,
        })
      }
    }
  }

  /** The landing marks between two moments of the clip (run seconds): a puff at the corner, and tell the caption. */
  function passMarks(from: number, to: number): void {
    if (!truck) return
    for (const m of opts.marks ?? []) {
      if (m.t <= from || m.t > to) continue
      opts.onMark?.(m)
      const puffs = m.kind === 'bumpStop' ? amber : m.kind === 'bottom' ? red : m.kind === 'touch' ? dust : null
      if (!puffs) continue
      if (m.kind === 'bottom' && !reduced.matches) shake = Math.max(shake, 0.5)
      const corners = m.corner >= 0 ? [m.corner] : [0, 1, 2, 3]
      for (const corner of corners) {
        const c = cornerAt(truck, corner, focusPos)
        for (let i = 0; i < 8; i++) {
          puffs.emit({
            x: c.x + (Math.random() - 0.5) * 0.3, y: Math.max(0.05, c.y - truck.radius * 0.3), z: c.z,
            vx: (Math.random() - 0.5) * 1.6, vy: 0.4 + Math.random() * 0.9, vz: (Math.random() - 0.5) * 1.6,
            life: 0.9 + Math.random() * 0.5, size: truck.radius * 0.6, grow: truck.radius * 1.2, alpha: m.kind === 'touch' ? 0.5 : 0.8,
          })
        }
      }
    }
  }

  function emitDust(p: Pose, dt: number): void {
    if (!truck || !run?.road || p.speed < 2) return
    // More dust the faster it goes (and the higher the graphics tier); it trails behind each wheel.
    const chance = Math.min(1, p.speed * dt * 1.2 * tierSettings().dust)
    for (let i = 0; i < 4; i++) {
      if (Math.random() > chance) continue
      const c = cornerAt(truck, i, focusPos)
      dust.emit({
        x: c.x - truck.radius * 0.8, y: Math.max(0.05, c.y - truck.radius * 0.8), z: c.z,
        vx: -p.speed * 0.25 + (Math.random() - 0.5), vy: 0.4 + Math.random() * 0.8, vz: (Math.random() - 0.5) * 1.2,
        life: 1.2 + Math.random() * 0.8, size: truck.radius * 0.7, grow: truck.radius * 2, alpha: 0.38,
      })
    }
  }

  /** Dust off a truck's wheels at `speed` (m/s): a rival's, `more` times as thick as your own. */
  function emitWheelDust(model: TruckModel, into: Puffs, speed: number, dt: number, more: number): void {
    const chance = Math.min(1, speed * dt * 1.2 * tierSettings().dust * more)
    for (let i = 0; i < 4; i++) {
      if (Math.random() > chance) continue
      const c = cornerAt(model, i, focusPos)
      into.emit({
        x: c.x - model.radius * 0.8, y: Math.max(0.05, c.y - model.radius * 0.8), z: c.z,
        vx: -speed * 0.2 + (Math.random() - 0.5), vy: 0.6 + Math.random() * 1.1, vz: (Math.random() - 0.5) * 1.6,
        life: 2.2 + Math.random() * 1.6, size: model.radius * 1.3, grow: model.radius * 6, alpha: 0.6,
      })
    }
  }

  function emitSmoke(focus: BreakFocus, dt: number, progress: number): void {
    if (!truck || focus.kind !== 'fade' || focus.corner < 0) return
    // A hot damper smokes more and more as the oil cooks.
    if (Math.random() > dt * 40 * (0.3 + progress)) return
    const c = cornerAt(truck, focus.corner, focusPos)
    smoke.emit({
      x: c.x, y: c.y + truck.radius * 0.7, z: c.z,
      vx: -0.4 + Math.random() * 0.3, vy: 0.5 + Math.random() * 0.4, vz: (Math.random() - 0.5) * 0.4,
      life: 1.4 + Math.random(), size: truck.radius * 0.5, grow: truck.radius * 1.5, alpha: 0.6,
    })
  }

  /** Put the truck (and the shaker's posts) where pose `p` says. Returns the truck's x in the scene. */
  function applyPose(p: Pose): number {
    const t = truck!
    // A streamed lap: every lap is driven over the same strip (`ClipStream`).
    const tx = streamLap > 0 ? wrapInto(p.distance - origin, streamLap) : p.distance - origin
    t.root.position.set(run?.road ? tx : 0, 0, 0)
    const pose: TruckPose = { z: p.z, pitch: p.pitch, roll: p.roll, wheelZ: p.wheelZ, distance: p.distance }
    t.pose(pose)
    if (!run?.road) {
      // Each pan sits under its wheel and rides up and down with the post; the base stays bolted to the floor.
      for (let i = 0; i < 4; i++) {
        const c = cornerAt(t, i, focusPos)
        posts[i]!.pan.position.set(c.x, p.ground, c.z)
        posts[i]!.base.position.set(c.x, 0, c.z)
      }
    }
    return run?.road ? tx : 0
  }

  /** Where photo mode's camera looks: the middle of the truck. */
  function photoTarget(tx: number, out: THREE.Vector3): THREE.Vector3 {
    const t = truck!
    return out.set(tx + (t.frontX + t.rearX) / 2, 1.6 * t.radius, 0)
  }

  /** Draw the frozen moment from the player's camera. */
  function drawPhoto(): void {
    if (!truck || !photo || clip.length === 0) return
    const length = clipLength()
    clipTime = Math.min(1, Math.max(0, photo.moment)) * length
    // The break shows only at the very end of a break replay.
    const atBreak = !!opts.focus && photo.moment >= 0.999
    if (atBreak && !broke) showBreak(opts.focus!)
    if (!atBreak && broke) {
      broke = false
      truck.breakCorner(null)
    }
    shake = 0
    const tx = applyPose(poseAt(clipTime))
    placeGhost(clipTime)
    placeRival(clipTime, 0)
    if (run?.road) props?.watch(tx, null)
    photoTarget(tx, camTarget)
    // The same clear space as the swing camera: it comes in rather than go into the trees.
    orbit(photo.turn, photo.lift, photoDistance * photo.zoom, camTarget, camPos)
    aim(tx)
    renderer.render(scene, camera)
  }

  function draw(dtReal: number): void {
    if (photo) {
      drawPhoto()
      return
    }
    if (!truck || clip.length === 0) {
      renderer.render(scene, camera)
      return
    }
    if (opts.stream) pull()
    const length = clipLength()
    const before = clipTime
    let dt = dtReal * opts.rate
    if (opts.stream) {
      // Hold the shot `lead` seconds behind the newest pose, easing the pace a little either way.
      const lead = opts.stream.lead
      if (length - clipTime > lead * 4) clipTime = Math.max(clipTime, length - lead)
      dt = dtReal * Math.min(1.25, Math.max(0.75, 1 + (length - clipTime - lead) * 0.8))
      clipTime = Math.min(length, clipTime + dt)
    } else if (!ended) {
      clipTime += dt
      if (clipTime >= length) {
        clipTime = length
        ended = true
        holding = 0
        if (opts.focus) showBreak(opts.focus)
        if (!opts.loop) opts.onEnd?.()
      }
    } else if (opts.loop) {
      holding += dtReal
      if (holding > HOLD) restart()
    }
    const p = poseAt(clipTime)
    const progress = length > 0 ? clipTime / length : 1
    const tx = applyPose(p)
    unwrapPuffs(tx)
    placeGhost(clipTime)
    placeRival(clipTime, ended ? 0 : dt)
    if (run?.road) props?.watch(tx, reduced.matches ? null : clipTime)
    if (opts.marks && clipTime > before) passMarks(clip[0]!.t + before, clip[0]!.t + clipTime)
    if (!ended) {
      emitDust(p, dt)
      if (opts.focus) emitSmoke(opts.focus, dt, progress)
    }
    // Puffs move on the clip's clock, so they slow down in slow motion too.
    const puffDt = ended ? dtReal * 0.6 : dt
    dust.update(puffDt)
    smoke.update(puffDt)
    amber.update(puffDt)
    red.update(puffDt)
    rivalDust.update(puffDt)
    shake = Math.max(0, shake - dtReal * 2.2)
    placeCamera(run?.road ? tx : 0, progress)
    renderer.render(scene, camera)
  }

  /** A streamed run: take the poses that have come in since the last frame. */
  function pull(): void {
    const s = opts.stream
    if (!s || !streamMine) return
    const newest = streamMine[streamMine.length - 1]
    for (const p of s.more(newest ? newest.t : -Infinity)) streamMine.push(p)
    if (s.ghostMore && streamGhost) {
      const g = streamGhost[streamGhost.length - 1]
      for (const p of s.ghostMore(g ? g.t : -Infinity)) streamGhost.push(p)
    }
  }

  /** When the truck goes round from the end of a streamed lap to its start, the dust in the air comes too. */
  function unwrapPuffs(tx: number): void {
    if (streamLap > 0) {
      const jump = tx < lastTx - streamLap / 2 ? -streamLap : tx > lastTx + streamLap / 2 ? streamLap : 0
      if (jump) for (const p of [dust, smoke, amber, red, rivalDust]) p.shift(jump)
    }
    lastTx = tx
  }

  function restart(): void {
    clipTime = 0
    cursor = 0
    ended = false
    broke = false
    holding = 0
    truck?.breakCorner(null)
    smoke.clear()
  }

  function tick(now: number): void {
    raf = 0
    const dt = Math.min(0.1, (now - lastTime) / 1000)
    lastTime = now
    if (!ended) frameTime(dt)
    draw(dt)
    if (!still()) loop()
  }

  /**
   * The clip has ended and the dust has settled: the picture is a still, so
   * it isn't drawn again until something wakes it (a new clip, the camera,
   * the look, the tier, or the view coming back on screen).
   */
  function still(): boolean {
    return ended && !opts.loop && !opts.stream && shake === 0 && [dust, smoke, amber, red, rivalDust].every((p) => p.empty)
  }

  function loop(): void {
    if (raf || !visible || clip.length === 0 || photo) return
    raf = requestAnimationFrame((now) => {
      if (!lastTime) lastTime = now
      tick(now)
    })
  }

  const sizer = new ResizeObserver(() => {
    resize()
    if (!raf) draw(0)
  })
  sizer.observe(canvas)
  const watcher = new IntersectionObserver((entries) => {
    visible = entries.some((e) => e.isIntersecting)
    lastTime = 0
    if (visible) loop()
  })
  watcher.observe(canvas)
  // A new graphics tier (picked, or Auto stepping down): new pixels, shadows, road and trees.
  const stopTier = onTierChange(() => {
    if (applyTier(renderer, lights.sun)) resize()
    if (clip.length) buildStrip()
    if (!raf) draw(0)
  })

  look()
  resize()

  return {
    setWeather(kind) {
      if (kind === weather) return
      weather = kind
      look()
    },
    setGrime(g) {
      truck?.setGrime(g)
      // A rival has driven the same stages: about as dirty.
      for (const r of rivals.values()) r.setGrime(g)
    },
    setLook(next) {
      if (next === truckLook) return
      truckLook = next
      truck?.setLook(next)
      ghost?.setLook(next)
      for (const r of rivals.values()) r.setLook(next)
      if (!raf) draw(0)
    },
    setNight(next) {
      if (JSON.stringify(next) === JSON.stringify(night)) return
      night = next
      fitLamps()
      look()
    },
    async setRun(next) {
      const mine = ++ticket
      // The scenery kit too. If it can't be fetched the truck still drives, on bare land.
      const [kit, more] = await Promise.all([
        props ? null : loadKit().catch(() => null),
        next.place && !raidside ? loadKit('raidside').catch(() => null) : null,
      ])
      if (mine !== ticket) return
      if (kit) useKit(kit)
      if (more && props) {
        props.add(more)
        raidside = true
      }
      const body = next.paint?.bodyYear ?? firstBody(next.cls)
      if (truck?.cls !== next.cls || truck.year !== body) {
        const model = await TruckModel.load(next.cls, body)
        if (mine !== ticket) return
        lamps?.dispose()
        lamps = null
        truck?.dispose()
        truck = model
        truck.setLook(truckLook)
        world.add(truck.root)
        fitLamps()
      }
      if (next.ghost && (ghost?.cls !== next.cls || ghost.year !== body)) {
        const model = await TruckModel.load(next.cls, body)
        if (mine !== ticket) {
          model.dispose()
          return
        }
        ghost?.dispose()
        ghost = model
        ghost.ghostly(new THREE.Color(GHOST_LOOK.tint), GHOST_LOOK.opacity, GHOST_LOOK.mix)
        ghost.setLook(truckLook)
        world.add(ghost.root)
      }
      for (const [year, r] of rivals) {
        if (r.cls === next.cls) continue
        r.dispose()
        rivals.delete(year)
      }
      const missing = (next.rivals ?? []).filter((year) => !rivals.has(year))
      const models = await Promise.all(missing.map((year) => TruckModel.load(next.cls, year, true).catch(() => null)))
      if (mine !== ticket) {
        for (const m of models) m?.dispose()
        return
      }
      models.forEach((model, i) => {
        if (!model) return
        model.setLook(truckLook)
        model.root.visible = false
        world.add(model.root)
        rivals.set(missing[i]!, model)
      })
      rivalShow = null
      if (rival) rival.root.visible = false
      rival = null
      if (ghost) {
        ghost.root.visible = false
        if (next.ghost) {
          ghost.stance = next.ghost.stance
          ghost.fit(next.ghost.parts)
          ghost.breakCorner(null)
        }
      }
      const indoors = !next.road
      const wasIndoors = !!run && !run.road
      const moved = run?.place !== next.place
      run = next
      // Uphill along the road (+x): a tilt about the cross-track axis.
      world.rotation.z = Math.atan(next.road ? next.grade ?? 0 : 0)
      clip = []
      // Indoors and outdoors have different air (haze, background), and so do two places.
      if (indoors !== wasIndoors || moved) look()
      truck.stance = next.stance
      truck.fit(next.parts)
      truck.breakCorner(null)
      truck.setGrime(next.grime ?? null)
      truck.setPaint(next.paint ?? null)
      clip = []
      ghostClip = []
      streamMine = streamGhost = null
      streamLap = 0
      dust.clear()
      smoke.clear()
      rivalDust.clear()
      // Get the shaders for what's now in the scene ready before its first frame. Where the
      // phone can (KHR_parallel_shader_compile) that happens off the main thread, so the
      // picture doesn't stall when the run starts (polish pack, 1 December 2026). Only a
      // head start: if it fails, the first frame compiles them as before.
      await renderer.compileAsync(scene, camera).catch(() => undefined)
    },
    play(next, o) {
      if (next.length === 0) return
      if (photo) {
        waiting = { clip: next, o }
        return
      }
      const sameRoad = clip.length > 0 && clip[0] === next[0] && !o.stream
      // A streamed run keeps its own copies, which grow as the run goes on.
      streamMine = o.stream ? next.slice() : null
      streamGhost = o.stream && run?.ghost ? (o.ghost ?? []).slice() : null
      clip = streamMine ?? next
      opts = o
      cursor = 0
      ghostClip = streamGhost ?? ((run?.ghost && o.ghost) || [])
      ghostCursor = 0
      if (ghost && ghostClip.length === 0) ghost.root.visible = false
      restart()
      if (rival) rival.root.visible = false
      rival = (o.rival && rivals.get(o.rival.paint.bodyYear)) || null
      rivalShow = run?.road && rival && o.rival ? o.rival : null
      rivalAhead = null
      rivalCursor = 0
      if (rival && truck) {
        rival.root.visible = false
        if (rivalShow) {
          rivalWidth = halfWidth(truck) + halfWidth(rival)
          rival.stance = rivalShow.stance
          rival.fit(rivalShow.parts)
          rival.setPaint(rivalShow.paint)
          rival.breakCorner(null)
          const b = rivalShow.broken
          if (rivalShow.kind === 'stopped' && b && b.corner >= 0) {
            if (b.kind === 'tire') rival.breakCorner(b.corner, 'flat')
            if (b.kind === 'axle') rival.breakCorner(b.corner, 'flop')
            if (b.kind === 'mount') rival.breakCorner(b.corner, 'mount')
          }
        }
      }
      if (o.finish) {
        shot = 'finish'
      } else if (rivalShow && !o.focus && !o.side) {
        // A meeting reads best from behind your truck (the one ahead in its dust), or from ahead for one coming up behind you.
        shot = rivalShow.kind === 'passedBy' ? 'front' : 'chase'
      } else if (!o.focus && !o.side) {
        shot = SHOTS[shotIndex++ % SHOTS.length]!
      } else {
        shot = 'side'
      }
      if (!sameRoad) buildStrip()
      if (rivalShow?.kind === 'stopped') {
        const first = clip[0]!
        const last = clip[clip.length - 1]!
        stoppedX = first.distance + (last.distance - first.distance) * RIVAL_SHOW.stoppedAt - origin
      }
      // A stream starts a moment behind the newest pose, and stays that far behind.
      if (o.stream) clipTime = Math.max(0, clipLength() - o.stream.lead)
      lastTx = truck && clip.length > 0 ? applyPose(poseAt(clipTime)) : 0
      dust.clear()
      amber.clear()
      red.clear()
      rivalDust.clear()
      loop()
    },
    stop() {
      if (photo) {
        waiting = 'stop'
        return
      }
      cancelAnimationFrame(raf)
      raf = 0
      clip = []
      ghostClip = []
      streamMine = streamGhost = null
      truck?.breakCorner(null)
      if (ghost) ghost.root.visible = false
      rivalShow = null
      if (rival) rival.root.visible = false
    },
    photoStart() {
      if (!truck || clip.length < 2) return null
      cancelAnimationFrame(raf)
      raf = 0
      // Start from the camera as it is, seen from the middle of the truck.
      const tx = applyPose(poseAt(clipTime))
      const target = photoTarget(tx, new THREE.Vector3())
      const off = cameraOnRoad().sub(target)
      photoDistance = Math.max(truck.radius * 3, off.length())
      const length = clipLength()
      photo = {
        moment: length > 0 ? clipTime / length : 1,
        turn: Math.atan2(off.x, -off.z),
        lift: Math.min(PHOTO_LIFT.max, Math.max(PHOTO_LIFT.min, Math.asin(Math.min(1, Math.max(-1, off.y / photoDistance))))),
        zoom: 1,
      }
      waiting = null
      drawPhoto()
      return { ...photo }
    },
    photoSet(c) {
      if (!photo) return
      photo = { ...c }
      drawPhoto()
    },
    photoEnd() {
      if (!photo) return
      photo = null
      const next = waiting
      waiting = null
      if (next === 'stop') this.stop()
      else if (next) this.play(next.clip, next.o)
      else {
        lastTime = 0
        loop()
      }
    },
    swingStart() {
      if (!truck) return null
      if (!swing) {
        // Start from the camera as it is, seen from the middle of the truck, so nothing jumps.
        const target = photoTarget(truck.root.position.x, new THREE.Vector3())
        const off = cameraOnRoad().sub(target)
        const d = Math.max(truck.radius * 3, off.length())
        swing = {
          turn: Math.atan2(off.x, -off.z),
          lift: Math.min(PHOTO_LIFT.max, Math.max(PHOTO_LIFT.min, Math.asin(Math.min(1, Math.max(-1, off.y / d))))),
          zoom: Math.min(SWING.zoom.max, Math.max(SWING.zoom.min, d / swingBase())),
        }
      }
      return { ...swing }
    },
    swingSet(c) {
      if (!swing) return
      swing = {
        turn: c.turn,
        lift: Math.min(PHOTO_LIFT.max, Math.max(PHOTO_LIFT.min, c.lift)),
        zoom: Math.min(SWING.zoom.max, Math.max(SWING.zoom.min, c.zoom)),
      }
      // A clip that has ended isn't redrawn on its own: show the new view now.
      if (!raf && !photo) draw(0)
    },
    swingEnd() {
      if (!swing) return
      swing = null
      if (!raf && !photo) draw(0)
    },
    snapshot(longSide) {
      const w0 = canvas.clientWidth
      const h0 = canvas.clientHeight
      if (!truck || w0 === 0 || h0 === 0) return null
      const k = longSide / Math.max(w0, h0)
      const width = Math.round(w0 * k)
      const height = Math.round(h0 * k)
      // Draw once at the photo's size and copy it off straight away (the
      // canvas keeps its picture only until the browser shows it), then put
      // the view back, all in one go.
      const ratio = renderer.getPixelRatio()
      renderer.setPixelRatio(1)
      renderer.setSize(width, height, false)
      frame(width / height)
      draw(0)
      const out = document.createElement('canvas')
      out.width = width
      out.height = height
      out.getContext('2d')?.drawImage(canvas, 0, 0, width, height)
      renderer.setPixelRatio(ratio)
      resize()
      draw(0)
      return out
    },
    dispose() {
      // A truck still loading for a run is thrown away when it arrives.
      ticket++
      cancelAnimationFrame(raf)
      sizer.disconnect()
      watcher.disconnect()
      stopLook()
      stopTier()
      truck?.dispose()
      ghost?.dispose()
      for (const r of rivals.values()) r.dispose()
      rivalDust.dispose()
      strip.geometry.dispose()
      hills.geometry.dispose()
      roadMat.dispose()
      tracks.dispose()
      landMat.dispose()
      water.geometry.dispose()
      waterMat.dispose()
      shopMat.dispose()
      props?.dispose()
      lamps?.dispose()
      wires.dispose()
      sky.dispose()
      dust.dispose()
      smoke.dispose()
      amber.dispose()
      red.dispose()
      renderer.dispose()
      // `dispose` alone leaves the canvas holding its place (and memory) on the graphics chip until the browser gets round to it.
      renderer.forceContextLoss()
    },
  }
}
