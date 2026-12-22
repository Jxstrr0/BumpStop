/**
 * Liveries on the 3D trucks (Kelbo picked them, 29 November 2026): a truck's
 * own body, trim and stripe colours, its race number on the number boards,
 * and its stickers, drawn by its paint material (`paint.ts`) with no extra
 * draw calls.
 *
 * **Finding the paint.** The HD trucks bake every colour, with soft shading,
 * into the mesh's corners. So when a model loads, `prepareLivery` looks at
 * each corner of the body shell: one whose colour is exactly the class's
 * body colour (`MODEL_PAINT`) times some shade, with the body's finish, is
 * body paint; the same for the trim, the magenta stripe and the number
 * boards. It marks each corner with a small number (`liveryKind`) that the
 * shader reads. Nothing outside the body shell is touched: the frame, the
 * wheels, the springs (the suspension is the show) keep their colours.
 *
 * **Repainting.** For a marked corner the shader works out how much it was
 * shaded (its colour over the baked colour) and lays that same shade on the
 * new colour, so the soft shadows stay. It swaps the finish too (a matte
 * black, a metal silver).
 *
 * **Stickers.** One picture per truck (`drawDecals`) holds both sides, the
 * right side in its top half and the left side in its bottom half, each laid
 * out so the words read the right way round. The shader places it on the
 * body's side panels by their position in the model (`DECAL_PLACES`), on
 * painted and board corners only, so a sticker never lands on a window,
 * lamp or handle.
 */
import * as THREE from 'three'
import type { ClassId } from '../data/classes'
import {
  DECAL_BANDS, DECAL_LOOK, DECAL_PLACES, FINISH, MATCH_TOLERANCE, MODEL_BOARD, MODEL_FINISH, MODEL_PAINT, MODEL_STRIPE, SUPPORTER_DECAL,
  type SideRect, type TruckPaint,
} from '../data/livery'
import { tierSettings } from './tiers'

/** What each marked corner is. 0 is everything else. */
export const KIND = { body: 1, trim: 2, stripe: 3, board: 4 } as const

/** One number board on the model, in the body shell's own space (m). */
export interface Board {
  x0: number
  x1: number
  y0: number
  y1: number
}

/** What `prepareLivery` learns about a model, kept on its scene. */
export interface LiveryInfo {
  /** The number board on each side, if the model has one: right (+z) and left (−z). */
  boards: { right: Board | null; left: Board | null }
  /** How many corners of each kind it found (for the tests and for checking). */
  found: Record<keyof typeof KIND, number>
}

/** The finish pair a corner carries, as the Blender script packs it (src/data/livery.ts `FINISH`). */
function finishOf(u: number, v: number): { rough: number; metal: number } {
  return { rough: (u - 0.25) * 2, metal: (v - 0.25) * 2 }
}

function linear(hex: string): [number, number, number] {
  const c = new THREE.Color(hex)
  return [c.r, c.g, c.b]
}

/**
 * Is this corner colour the baked colour times one shade (the baked shading
 * runs from 0.36 to 1, see `bake_shade`)? Ratios channel by channel must
 * agree to within `MATCH_TOLERANCE`.
 */
export function shadeOf(r: number, g: number, b: number, baked: readonly [number, number, number]): number | null {
  const ratios = [r / baked[0], g / baked[1], b / baked[2]]
  const hi = Math.max(...ratios)
  const lo = Math.min(...ratios)
  if (hi > 1.02 || lo < 0.3 || hi - lo > MATCH_TOLERANCE * hi) return null
  return (r + g + b) / (baked[0] + baked[1] + baked[2])
}

/** What each kind of corner was baked with in a class: colour (linear) and finish. */
export function liveryLooks(cls: ClassId): { kind: number; baked: [number, number, number]; finish: { rough: number; metal: number } }[] {
  return [
    { kind: KIND.body, baked: linear(MODEL_PAINT[cls].body), finish: FINISH[MODEL_FINISH.body] },
    { kind: KIND.trim, baked: linear(MODEL_PAINT[cls].trim), finish: FINISH[MODEL_FINISH.trim] },
    { kind: KIND.stripe, baked: linear(MODEL_STRIPE), finish: FINISH[MODEL_FINISH.stripe] },
    { kind: KIND.board, baked: linear(MODEL_BOARD), finish: FINISH[MODEL_FINISH.board] },
  ]
}

/** What one corner of the body shell is (a `KIND`, or 0), from its colour (linear) and its finish pair. */
export function cornerKind(r: number, g: number, b: number, u: number, v: number, looks: ReturnType<typeof liveryLooks>): number {
  const f = finishOf(u, v)
  for (const l of looks) {
    if (Math.abs(f.rough - l.finish.rough) > 0.02 || Math.abs(f.metal - l.finish.metal) > 0.02) continue
    if (shadeOf(r, g, b, l.baked) !== null) return l.kind
  }
  return 0
}

/**
 * Mark every corner of a freshly loaded model with what it is (body, trim,
 * stripe, board or nothing) and find its number boards. Run once per model
 * file: the copies share the marks. (A truck in a newer body shares the rest
 * of its meshes with the first one, already marked.)
 */
export function prepareLivery(scene: THREE.Group, cls: ClassId): LiveryInfo {
  const looks = liveryLooks(cls)
  const shell = new Set<THREE.Object3D>()
  scene.getObjectByName('BodyShell')?.traverse((o) => shell.add(o))
  const found = { body: 0, trim: 0, stripe: 0, board: 0 }
  const names = Object.keys(KIND) as (keyof typeof KIND)[]
  const box = { right: null as Board | null, left: null as Board | null }
  scene.traverse((o) => {
    const mesh = o as THREE.Mesh
    if (!mesh.isMesh || mesh.geometry.hasAttribute('liveryKind')) return
    const geo = mesh.geometry
    const count = geo.getAttribute('position').count
    const kinds = new Uint8Array(count)
    const col = geo.getAttribute('color')
    const uv = geo.getAttribute('uv')
    const onShell = shell.has(mesh) && (mesh.material as THREE.Material).name === 'Truck' && col && uv
    if (onShell) {
      const pos = geo.getAttribute('position')
      const nor = geo.getAttribute('normal')
      for (let i = 0; i < count; i++) {
        const kind = cornerKind(col.getX(i), col.getY(i), col.getZ(i), uv.getX(i), uv.getY(i), looks)
        if (kind === 0) continue
        kinds[i] = kind
        found[names[kind - 1]!]++
        // The boards' outward faces: grow that side's rectangle.
        if (kind === KIND.board && nor && Math.abs(nor.getZ(i)) > 0.7) {
          const side = nor.getZ(i) > 0 ? 'right' : 'left'
          const x = pos.getX(i)
          const y = pos.getY(i)
          const b = box[side]
          box[side] = b ? { x0: Math.min(b.x0, x), x1: Math.max(b.x1, x), y0: Math.min(b.y0, y), y1: Math.max(b.y1, y) } : { x0: x, x1: x, y0: y, y1: y }
        }
      }
    }
    // Every mesh gets the marks (zeros off the body), so the shader never reads a missing one.
    geo.setAttribute('liveryKind', new THREE.BufferAttribute(kinds, 1))
  })
  const info: LiveryInfo = { boards: box, found }
  scene.userData.livery = info
  return info
}

// ── The shader ──

/** The values a truck's paint material reads. */
export interface LiveryUniforms {
  /** The new colour for body, trim and stripe (linear). */
  uLiveryColour: { value: THREE.Color[] }
  /** The colour each kind was baked with (linear): body, trim, stripe, board. */
  uLiveryBaked: { value: THREE.Color[] }
  /** Roughness and metalness for body, trim and stripe. */
  uLiveryFinish: { value: THREE.Vector2[] }
  uDecal: { value: THREE.Texture | null }
  /** The sides' part of the picture on the model: x0, x1, y0, y1 (m). */
  uDecalFrame: { value: THREE.Vector4 }
  /** The roof's part: x0, x1, z0, z1 (m), and the lowest it reaches (y, m). */
  uDecalRoof: { value: THREE.Vector4 }
  uDecalRoofY: { value: number }
  uDecalOn: { value: number }
}

export function liveryUniforms(cls: ClassId): LiveryUniforms {
  const baked = [MODEL_PAINT[cls].body, MODEL_PAINT[cls].trim, MODEL_STRIPE, MODEL_BOARD].map((h) => new THREE.Color(h))
  const f = DECAL_PLACES[cls].frame
  const roof = DECAL_PLACES[cls].roof
  return {
    uLiveryColour: { value: baked.slice(0, 3).map((c) => c.clone()) },
    uLiveryBaked: { value: baked },
    uLiveryFinish: {
      value: [MODEL_FINISH.body, MODEL_FINISH.trim, MODEL_FINISH.stripe].map((k) => new THREE.Vector2(FINISH[k].rough, FINISH[k].metal)),
    },
    uDecal: { value: null },
    uDecalFrame: { value: new THREE.Vector4(f.x0, f.x1, f.y0, f.y1) },
    uDecalRoof: { value: new THREE.Vector4(roof.x0, roof.x1, roof.z0, roof.z1) },
    uDecalRoofY: { value: roof.minY },
    uDecalOn: { value: 0 },
  }
}

/** Put a truck's colours into the uniforms (the stickers are `drawDecals`'s job). */
export function setLiveryColours(u: LiveryUniforms, p: TruckPaint): void {
  const slots = [[p.body, p.bodyFinish], [p.trim, p.trimFinish], [p.stripe, p.stripeFinish]] as const
  slots.forEach(([hex, finish], i) => {
    u.uLiveryColour.value[i]!.set(hex)
    u.uLiveryFinish.value[i]!.set(FINISH[finish].rough, FINISH[finish].metal)
  })
}

/** Each band of the stickers' picture as GLSL: its top and foot, as shares of the height from the top. */
const band = (b: readonly [number, number]) => `${b[0].toFixed(3)}, ${b[1].toFixed(3)}`
const RIGHT = band(DECAL_BANDS.right)
const LEFT = band(DECAL_BANDS.left)
const ROOF = band(DECAL_BANDS.roof)

/** The pieces of shader code the paint material adds (`paint.ts` puts them in order). */
export const LIVERY_CHUNKS = {
  vertexHead: /* glsl */ `
attribute float liveryKind;
varying float vLiveryKind;
varying vec3 vLiveryPos;
varying vec3 vLiveryNormal;
`,
  vertexBody: /* glsl */ `
vLiveryKind = liveryKind;
vLiveryPos = transformed;
vLiveryNormal = objectNormal;
`,
  fragmentHead: /* glsl */ `
uniform vec3 uLiveryColour[3];
uniform vec3 uLiveryBaked[4];
uniform vec2 uLiveryFinish[3];
uniform sampler2D uDecal;
uniform vec4 uDecalFrame;
uniform vec4 uDecalRoof;
uniform float uDecalRoofY;
uniform float uDecalOn;
// A spot on one band of the stickers' picture: across (0 to 1) and up (0 at the band's foot, 1 at its top).
vec2 liveryBand(float u, float v, float top, float foot) {
  return vec2(u, 1.0 - (top + (1.0 - v) * (foot - top)));
}
varying float vLiveryKind;
varying vec3 vLiveryPos;
varying vec3 vLiveryNormal;
`,
  /** After the corner's own colour: the new paint with the old shading, then the stickers. */
  colour: /* glsl */ `
vec2 liveryFin = vec2(-1.0);
float liveryDecalA = 0.0;
{
  float k = floor(vLiveryKind + 0.5);
  if (k > 0.5) {
    vec3 baked = k < 1.5 ? uLiveryBaked[0] : k < 2.5 ? uLiveryBaked[1] : k < 3.5 ? uLiveryBaked[2] : uLiveryBaked[3];
    // How shaded this spot was baked: the same shade goes on the new paint and on the stickers.
    float shade = clamp(dot(diffuseColor.rgb, vec3(1.0)) / max(dot(baked, vec3(1.0)), 1e-4), 0.0, 1.2);
    if (k < 3.5) {
      vec3 paint = k < 1.5 ? uLiveryColour[0] : k < 2.5 ? uLiveryColour[1] : uLiveryColour[2];
      liveryFin = k < 1.5 ? uLiveryFinish[0] : k < 2.5 ? uLiveryFinish[1] : uLiveryFinish[2];
      diffuseColor.rgb = paint * shade;
    }
    if (uDecalOn > 0.5) {
      vec3 n = normalize(vLiveryNormal);
      vec4 d = vec4(0.0);
      float facing = 0.0;
      // The sides: a sticker fades out as the panel turns to face up or down, and
      // only the outside gets one (not the inside of the far side, seen over the bed).
      float side = smoothstep(0.45, 0.7, abs(n.z)) * step(0.0, n.z * vLiveryPos.z);
      float u = (vLiveryPos.x - uDecalFrame.x) / (uDecalFrame.y - uDecalFrame.x);
      float v = (vLiveryPos.y - uDecalFrame.z) / (uDecalFrame.w - uDecalFrame.z);
      if (side > 0.0 && u > 0.0 && u < 1.0 && v > 0.0 && v < 1.0) {
        // The left side's band is laid out from the front, so its words read left to right too.
        d = n.z > 0.0 ? texture2D(uDecal, liveryBand(u, v, ${RIGHT}))
                      : texture2D(uDecal, liveryBand(1.0 - u, v, ${LEFT}));
        facing = side;
      }
      // The roof: read from the truck's left, the top of the words towards its right.
      float up = smoothstep(0.75, 0.9, n.y);
      float ru = (uDecalRoof.y - vLiveryPos.x) / (uDecalRoof.y - uDecalRoof.x);
      float rv = (vLiveryPos.z - uDecalRoof.z) / (uDecalRoof.w - uDecalRoof.z);
      if (up > 0.0 && vLiveryPos.y > uDecalRoofY && ru > 0.0 && ru < 1.0 && rv > 0.0 && rv < 1.0) {
        d = texture2D(uDecal, liveryBand(ru, rv, ${ROOF}));
        facing = up;
      }
      liveryDecalA = d.a * facing;
      diffuseColor.rgb = mix(diffuseColor.rgb, d.rgb * shade, liveryDecalA);
    }
  }
}
`,
  /** After the finish is read: the paint's own finish, and vinyl over the stickers. */
  finish: /* glsl */ `
if (liveryFin.x >= 0.0) {
  roughnessFactor = liveryFin.x;
  metalnessFactor = liveryFin.y;
}
roughnessFactor = mix(roughnessFactor, 0.4, liveryDecalA);
metalnessFactor = mix(metalnessFactor, 0.0, liveryDecalA);
`,
} as const

// ── The stickers' picture ──

const HEAD = "'Big Shoulders', 'Arial Narrow', sans-serif"
/** The studio font, for the Longlight Supporter sticker (a studio piece). */
const STUDIO = "'Space Grotesk', system-ui, sans-serif"

let fontsReady: Promise<void> | null = null
/** The sticker font (Big Shoulders, self-hosted), loaded once; the stickers are drawn again when it arrives. */
export function decalFonts(): Promise<void> {
  if (!fontsReady) {
    const fonts = typeof document !== 'undefined' ? document.fonts : undefined
    fontsReady = fonts
      ? Promise.all([fonts.load(`800 64px ${HEAD}`), fonts.load(`700 64px ${HEAD}`), fonts.load(`500 64px ${STUDIO}`)]).then(() => undefined, () => undefined)
      : Promise.resolve()
  }
  return fontsReady
}

/** How light a colour looks (0 black to 1 white). */
function lightness(hex: string): number {
  const c = new THREE.Color(hex)
  return 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath()
  // Older phones' browsers have no roundRect: square corners there.
  if (typeof ctx.roundRect === 'function') ctx.roundRect(x, y, w, h, Math.min(r, h / 2, w / 2))
  else ctx.rect(x, y, w, h)
}

/** Text in a box: as big as fits its height share and the box's width. */
function fitText(ctx: CanvasRenderingContext2D, text: string, weight: number, maxW: number, maxH: number, family = HEAD): number {
  let size = maxH
  ctx.font = `${weight} ${size}px ${family}`
  const w = ctx.measureText(text).width
  if (w > maxW) size = size * (maxW / w)
  ctx.font = `${weight} ${size}px ${family}`
  return size
}

/** A rectangle on the stickers' picture, in centimetres of the truck (each band is drawn to true scale). */
interface Box {
  x: number
  y: number
  w: number
  h: number
}

/** The title: a band in ink on light paint, paper on dark, with a thin line of the stripe's colour inside its edge and the name across it (on two lines if that's bigger). */
function titleSticker(ctx: CanvasRenderingContext2D, r: Box, title: string, p: TruckPaint): void {
  const text = title.toUpperCase()
  const darkTitle = lightness(p.body) > DECAL_LOOK.lightPaint
  const pad = Math.min(r.h, r.w) * 0.25
  let lines = [text]
  let size = fitText(ctx, text, 800, r.w - 2 * pad, r.h * 0.62)
  const words = text.split(' ')
  if (words.length > 1) {
    // The split nearest the middle, by letters.
    const gap = (i: number) => Math.abs(words.slice(0, i).join(' ').length - words.slice(i).join(' ').length)
    let best = 1
    for (let i = 2; i < words.length; i++) if (gap(i) < gap(best)) best = i
    const two = [words.slice(0, best).join(' '), words.slice(best).join(' ')]
    const size2 = Math.min(...two.map((l) => fitText(ctx, l, 800, r.w - 2 * pad, r.h * 0.36)))
    if (size2 > size * 1.15) {
      lines = two
      size = size2
    }
  }
  ctx.font = `800 ${size}px ${HEAD}`
  const textW = Math.max(...lines.map((l) => ctx.measureText(l).width))
  const w = Math.min(r.w, textW + 2 * pad)
  const h = lines.length === 1 ? r.h : Math.min(r.h, size * 2.3 + pad)
  const x = r.x + (r.w - w) / 2
  const y = r.y + (r.h - h) / 2
  const edge = Math.min(w, h)
  roundRect(ctx, x, y, w, h, edge * 0.18)
  ctx.fillStyle = darkTitle ? DECAL_LOOK.ink : DECAL_LOOK.paper
  ctx.fill()
  roundRect(ctx, x + edge * 0.07, y + edge * 0.07, w - edge * 0.14, h - edge * 0.14, edge * 0.13)
  ctx.lineWidth = edge * 0.035
  ctx.strokeStyle = p.stripe
  ctx.stroke()
  ctx.fillStyle = darkTitle ? DECAL_LOOK.paper : DECAL_LOOK.ink
  lines.forEach((l, i) => {
    const at = y + h / 2 + (i - (lines.length - 1) / 2) * size * 1.05
    ctx.fillText(l, x + w / 2, at + size * 0.05)
  })
}

/** A race number in ink, as big as fits its box. */
function raceNumber(ctx: CanvasRenderingContext2D, r: Box, n: number): void {
  const text = String(n)
  ctx.fillStyle = DECAL_LOOK.ink
  const size = fitText(ctx, text, 800, r.w * 0.8, r.h * 0.86)
  ctx.fillText(text, r.x + r.w / 2, r.y + r.h / 2 + size * 0.05)
}

/**
 * Draw a truck's stickers: the race number on each number board and on the
 * roof, the title sticker and the small ones. Each side has its own band of
 * the picture, laid out from the front of the truck on that side, so the
 * words read left to right whichever side you see; the roof has the third
 * band (`DECAL_BANDS`). Each band is drawn in the truck's own centimetres,
 * so nothing is stretched however the band is shaped.
 */
export function drawDecals(canvas: HTMLCanvasElement, p: TruckPaint, cls: ClassId, boards: LiveryInfo['boards']): void {
  const W = canvas.width
  const H = canvas.height
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.clearRect(0, 0, W, H)
  const places = DECAL_PLACES[cls]
  const f = places.frame
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  /** Draw in centimetres onto one band: `wide` × `high` cm fill it. */
  const onBand = (b: readonly [number, number], wide: number, high: number, draw: () => void) => {
    ctx.setTransform(W / wide, 0, 0, (H * (b[1] - b[0])) / high, 0, H * b[0])
    draw()
  }

  for (const side of ['right', 'left'] as const) {
    /** A rectangle on the side (m) in this band's centimetres, measured from the front on the left side. */
    const box = (r: SideRect): Box => {
      const a = side === 'right' ? r.x0 - f.x0 : f.x1 - r.x1
      return { x: a * 100, y: (f.y1 - r.y1) * 100, w: (r.x1 - r.x0) * 100, h: (r.y1 - r.y0) * 100 }
    }
    onBand(DECAL_BANDS[side], (f.x1 - f.x0) * 100, (f.y1 - f.y0) * 100, () => {
      const board = boards[side]
      if (board && p.number !== null) raceNumber(ctx, box(board), p.number)
      if (p.title && places.title) titleSticker(ctx, box(places.title), p.title, p)
      // Small stickers: shared out between the patches (front first), in rows across each.
      // The Longlight Supporter sticker, when it's on, goes first.
      const small: SmallSticker[] = [...(p.supporter ? [{ text: SUPPORTER_DECAL.words, ll: true }] : []), ...p.stickers.map((text) => ({ text, ll: false }))]
      let next = 0
      places.stickers.forEach((patch, k) => {
        const take = Math.ceil((small.length - next) / (places.stickers.length - k))
        const these = small.slice(next, next + take)
        next += take
        if (these.length > 0) stickerPatch(ctx, box(patch), these)
      })
    })
  }

  // The roof, read from the truck's left: across is front to back, up the band is towards the right side.
  const roof = places.roof
  const across = (roof.x1 - roof.x0) * 100
  const deep = (roof.z1 - roof.z0) * 100
  onBand(DECAL_BANDS.roof, across, deep, () => {
    const r = { x: across * 0.04, y: deep * 0.08, w: across * 0.92, h: deep * 0.84 }
    if (roof.show === 'number' && p.number !== null) {
      // A paper plate under the number, as on a real roof.
      roundRect(ctx, r.x, r.y, r.w, r.h, Math.min(r.w, r.h) * 0.12)
      ctx.fillStyle = DECAL_LOOK.paper
      ctx.fill()
      raceNumber(ctx, r, p.number)
    }
    if (roof.show === 'title' && p.title) titleSticker(ctx, r, p.title, p)
  })
  ctx.setTransform(1, 0, 0, 1, 0, 0)
}

/** One small sticker: a sponsor's or a win's on paper, or the Longlight Supporter one in the studio's colours. */
interface SmallSticker {
  text: string
  ll: boolean
}

/** Small stickers, all the same size in a grid across their patch; a short last row sits in the middle. */
function stickerPatch(ctx: CanvasRenderingContext2D, r: Box, texts: readonly SmallSticker[]): void {
  const rows = texts.length > 2 ? 2 : 1
  const gap = Math.min(r.w, r.h) * 0.08
  const h = (r.h - gap * (rows - 1)) / rows
  const perRow = Math.ceil(texts.length / rows)
  const w = (r.w - gap * (perRow - 1)) / perRow
  texts.forEach(({ text, ll }, i) => {
    const row = Math.floor(i / perRow)
    const col = i % perRow
    const inRow = Math.min(perRow, texts.length - row * perRow)
    const x = r.x + (r.w - (inRow * w + (inRow - 1) * gap)) / 2 + col * (w + gap)
    const y = r.y + row * (h + gap)
    roundRect(ctx, x, y, w, h, Math.min(w, h) * 0.2)
    ctx.fillStyle = ll ? SUPPORTER_DECAL.fill : DECAL_LOOK.paper
    ctx.fill()
    ctx.lineWidth = Math.min(w, h) * (ll ? 0.08 : 0.05)
    ctx.strokeStyle = ll ? SUPPORTER_DECAL.edge : DECAL_LOOK.ink
    ctx.stroke()
    ctx.fillStyle = ll ? SUPPORTER_DECAL.text : DECAL_LOOK.ink
    const words = text.toUpperCase()
    const size = ll ? fitText(ctx, words, 500, w * 0.82, h * 0.5, STUDIO) : fitText(ctx, words, 700, w * 0.86, h * 0.6)
    ctx.fillText(words, x + w / 2, y + h / 2 + size * 0.05)
  })
}

/** A fresh canvas for a truck's stickers, smaller on the Lite tier. */
export function decalCanvas(): HTMLCanvasElement {
  const c = document.createElement('canvas')
  const scale = tierSettings().liteModels ? 0.5 : 1
  c.width = DECAL_LOOK.width * scale
  c.height = DECAL_LOOK.height * scale
  return c
}
