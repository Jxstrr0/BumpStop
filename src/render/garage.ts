/**
 * The garage view on the build screen (plan PR 5): the truck you're building,
 * in 3D, sitting at its own ride height on a turntable in the team's workshop.
 *
 * Softer springs or less preload and it squats lower; stiffer and it sits up.
 * The turntable turns slowly on its own (not with reduced motion), and a
 * sideways drag turns it by hand. The camera stays put on the workshop's open
 * side (Kelbo's rule: nothing stands between the cameras and the truck), so
 * the walls and the clutter are always behind it. It's the shaker rig's
 * workshop from the scenery kit, one draw call; until the kit is in (or if
 * it can't be fetched) the truck stands on a plain floor.
 * Up-and-down drags still scroll the page, so the view
 * never traps a thumb.
 *
 * It only draws while it's on screen, to save the battery.
 */
import * as THREE from 'three'
import { firstBody } from '../data/bodies'
import type { ClassId } from '../data/classes'
import type { TruckLook } from '../data/graphics'
import type { TruckPaint } from '../data/livery'
import { SHAKER_FLOOR } from '../data/scenery'
import { addLights, applyLook, applyTier, cssColour, isDark, makeRenderer, onLookChange } from './look'
import { frameTime, onTierChange } from './tiers'
import { decalFonts } from './livery'
import { kitMaterial, loadKit } from './scenery'
import { REST_POSE, TruckModel, type FittedParts, type Stance } from './truckModel'

export interface Garage {
  /** Show this class's truck at this stance, with these parts bolted on. Resolves once the model is in. */
  show(cls: ClassId, stance: Stance, parts: FittedParts): Promise<void>
  /** The truck's livery (`src/sim/livery.ts`), kept for the next truck too; null is the factory paint. Its body goes on at the next `show`. */
  setPaint(p: TruckPaint | null): void
  /**
   * The truck from the front three-quarter, drawn at `width` × `height`
   * pixels and copied onto a plain canvas (for the truck card, plan PR 12).
   * Null before a truck is in.
   */
  snapshot(width: number, height: number): HTMLCanvasElement | null
  /** Truck, X-ray or Both: the body as built, taken off, or see-through (v1.27). */
  setLook(look: TruckLook): void
  dispose(): void
}

/** Turns per second when turning on its own. */
const AUTO_TURN = 0.04
/** After a drag, wait this long before turning on its own again (ms). */
const HAND_PAUSE = 4000
/** Where the camera stands round the room (radians): the open side, a little towards the shelves so the walls have some depth. */
const CAMERA_AT = -Math.PI / 2 - 0.16
/** The turntable's radius, in truck lengths, and its thickness (m). */
const TURNTABLE = { radius: 0.56, thick: 0.03 }
/** The truck card's angle: the front three-quarter, nose to the left (radians around the truck). */
const SNAPSHOT_TURN = 0.75

export function createGarage(canvas: HTMLCanvasElement): Garage {
  const renderer = makeRenderer(canvas)
  const scene = new THREE.Scene()
  const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 200)
  const lights = addLights(scene, 6)

  // The plain floor: a big disc in the panel colour with the roadbook's ruled lines.
  const floorMat = new THREE.MeshStandardMaterial({ roughness: 0.95, metalness: 0 })
  const floor = new THREE.Mesh(new THREE.CircleGeometry(9, 48), floorMat)
  floor.rotation.x = -Math.PI / 2
  floor.receiveShadow = true
  scene.add(floor)
  let grid = new THREE.GridHelper(16, 16)
  scene.add(grid)

  // The workshop round it, once the scenery kit is in: walls and clutter, a floor out to them, and the turntable.
  const room = new THREE.Group()
  const roomMat = kitMaterial()
  const roomFloor = new THREE.Mesh(new THREE.PlaneGeometry(90, 90), floorMat)
  roomFloor.rotation.x = -Math.PI / 2
  roomFloor.position.y = -TURNTABLE.thick
  roomFloor.receiveShadow = true
  const plateMat = new THREE.MeshStandardMaterial({ roughness: 0.8, metalness: 0.1 })
  const plate = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, TURNTABLE.thick, 64), plateMat)
  plate.position.y = -TURNTABLE.thick / 2
  plate.receiveShadow = true
  room.add(roomFloor, plate)
  let gone = false
  void loadKit().then((kit) => {
    const shape = kit.get('Shop')
    if (gone || !shape) return
    const walls = new THREE.Mesh(shape, roomMat)
    walls.position.y = -SHAKER_FLOOR - TURNTABLE.thick
    room.add(walls)
    scene.add(room)
    look()
  }).catch(() => undefined)

  /** The workshop, or the plain floor (before the kit is in, and on the truck card). */
  function showRoom(on: boolean): void {
    room.visible = on
    floor.visible = grid.visible = !on
    applyLook(scene, lights)
    if (!on) return
    // Indoors. After dark the shop's own lights are on: softer than day, brighter than a night stage.
    scene.background = cssColour('--panel-2', '#ece8dc').multiplyScalar(isDark() ? 0.5 : 0.8)
    if (isDark()) {
      lights.hemi.color.set(0xf1e6d2)
      lights.hemi.groundColor.set(0x4a4640)
      lights.hemi.intensity = 1.7
    }
  }

  function look(): void {
    floorMat.color.copy(cssColour('--panel-2', '#ece8dc'))
    scene.remove(grid)
    grid.dispose()
    const line = cssColour('--line', '#d4cebf')
    grid = new THREE.GridHelper(16, 16, line, line)
    grid.position.y = 0.002
    scene.add(grid)
    // The walls sit back a little in the dark, so the truck stands out.
    roomMat.color.setScalar(isDark() ? 0.6 : 1)
    plateMat.color.copy(line)
    showRoom(room.parent !== null)
    draw()
  }
  const stopLook = onLookChange(look)

  let truck: TruckModel | null = null
  let paint: TruckPaint | null = null
  let truckLook: TruckLook = 'truck'
  let wanted = 0
  let turn = 0.6
  let lastHand = -Infinity
  let raf = 0
  /** When the last turntable frame came; 0 while it rests. */
  let frameAt = 0
  let lastTime = 0
  let visible = true
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)')

  /** Turn the truck so the camera, standing `at` round the room, sees it from `turn` round the truck. */
  function frameCamera(at = CAMERA_AT): void {
    const len = truck?.length ?? 5
    const height = truck ? truck.radius * 4.2 : 2
    const dist = len * 1.55 + 1.5
    camera.position.set(Math.cos(at) * dist, height + len * 0.32, Math.sin(at) * dist)
    camera.lookAt(0, height * 0.42, 0)
    if (truck) truck.root.rotation.y = turn - at
    plate.scale.set(len * TURNTABLE.radius, 1, len * TURNTABLE.radius)
  }

  function resize(): void {
    const w = canvas.clientWidth
    const h = canvas.clientHeight
    if (w === 0 || h === 0) return
    renderer.setSize(w, h, false)
    camera.aspect = w / h
    camera.updateProjectionMatrix()
    draw()
  }

  function draw(at = CAMERA_AT): void {
    frameCamera(at)
    renderer.render(scene, camera)
  }

  /** The start screen lies over every tab (`startScreen.ts` sets this), so nobody can see the truck turn. */
  const covered = () => document.documentElement.classList.contains('on-start')

  function animating(): boolean {
    return visible && !covered() && !reduced.matches && performance.now() - lastHand > HAND_PAUSE
  }

  function tick(now: number): void {
    raf = 0
    const dt = Math.min(0.1, (now - lastTime) / 1000)
    lastTime = now
    // `dt` leaves out the time spent drawing, so the smoothness word gets the true gap between frames.
    const gap = frameAt ? (now - frameAt) / 1000 : 0
    frameAt = now
    frameTime(dt, gap)
    turn += dt * AUTO_TURN * Math.PI * 2
    draw()
    loop()
  }

  function loop(): void {
    if (raf) return
    if (!animating()) {
      frameAt = 0
      return
    }
    lastTime = performance.now()
    raf = requestAnimationFrame(tick)
  }

  // Sideways drags turn the truck. `touch-action: pan-y` (in the CSS) leaves
  // up-and-down to the page; if the page scrolls, the browser cancels the drag.
  let dragX: number | null = null
  canvas.addEventListener('pointerdown', (e) => {
    dragX = e.clientX
    canvas.setPointerCapture(e.pointerId)
  })
  canvas.addEventListener('pointermove', (e) => {
    if (dragX === null) return
    turn += ((e.clientX - dragX) / Math.max(1, canvas.clientWidth)) * Math.PI * 1.5
    dragX = e.clientX
    lastHand = performance.now()
    draw()
  })
  const endDrag = () => {
    dragX = null
    lastHand = performance.now()
    window.setTimeout(loop, HAND_PAUSE + 50)
  }
  canvas.addEventListener('pointerup', endDrag)
  canvas.addEventListener('pointercancel', endDrag)

  const sizer = new ResizeObserver(resize)
  sizer.observe(canvas)
  const watcher = new IntersectionObserver((entries) => {
    visible = entries.some((e) => e.isIntersecting)
    if (visible) loop()
  })
  watcher.observe(canvas)
  const uncover = new MutationObserver(() => loop())
  uncover.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] })
  const onReduced = () => loop()
  reduced.addEventListener('change', onReduced)
  // A new graphics tier (picked, or Auto stepping down): new pixels and shadows.
  const stopTier = onTierChange(() => {
    if (applyTier(renderer, lights.sun)) resize()
    else draw()
  })

  look()
  resize()

  return {
    async show(cls, stance, parts) {
      const ticket = ++wanted
      const body = paint?.bodyYear ?? firstBody(cls)
      if (truck?.cls !== cls || truck.year !== body) {
        const next = await TruckModel.load(cls, body)
        // A newer request came in while this one loaded.
        if (ticket !== wanted) return
        truck?.dispose()
        truck = next
        truck.setLook(truckLook)
        truck.setPaint(paint)
        scene.add(truck.root)
        const reach = truck.length * 0.7
        const cam = lights.sun.shadow.camera
        cam.left = cam.bottom = -reach
        cam.right = cam.top = reach
        cam.updateProjectionMatrix()
        // Get the new truck's shaders ready before its first frame (off the main thread where
        // the phone can), so the Build tab's picture doesn't stall (polish pack, 1 December 2026).
        await renderer.compileAsync(scene, camera).catch(() => undefined)
        if (ticket !== wanted) return
      }
      truck.stance = stance
      truck.fit(parts)
      truck.pose(REST_POSE)
      draw()
      loop()
    },
    snapshot(width, height) {
      if (!truck) return null
      // Draw once at the card's size, copy it off straight away (the
      // canvas keeps its picture only until the browser shows it), then put
      // the view back. All in one go, so the page never shows the big frame.
      const ratio = renderer.getPixelRatio()
      const wasTurn = turn
      turn = SNAPSHOT_TURN
      // The card shows the truck as built, whatever the view is set to, on a plain floor so the card stays easy to read.
      truck.setLook('truck')
      showRoom(false)
      renderer.setPixelRatio(1)
      renderer.setSize(width, height, false)
      camera.aspect = width / height
      camera.updateProjectionMatrix()
      draw(turn)
      const out = document.createElement('canvas')
      out.width = width
      out.height = height
      out.getContext('2d')?.drawImage(canvas, 0, 0, width, height)
      turn = wasTurn
      truck.setLook(truckLook)
      showRoom(room.parent !== null)
      renderer.setPixelRatio(ratio)
      resize()
      return out
    },
    setLook(next) {
      truckLook = next
      truck?.setLook(next)
      draw()
    },
    setPaint(next) {
      paint = next
      truck?.setPaint(next)
      draw()
      // The sticker font may arrive a moment later: draw again then.
      void decalFonts().then(() => draw())
    },
    dispose() {
      gone = true
      cancelAnimationFrame(raf)
      sizer.disconnect()
      watcher.disconnect()
      uncover.disconnect()
      reduced.removeEventListener('change', onReduced)
      stopLook()
      stopTier()
      truck?.dispose()
      renderer.dispose()
    },
  }
}
