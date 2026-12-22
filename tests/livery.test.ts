/**
 * Liveries (Kelbo picked them, 29 November 2026): your paint, race number
 * and sponsor stickers, and the rival teams' colours.
 *
 * The models aren't marked with which corners are body paint, so the game
 * finds them by colour and finish (`src/render/livery.ts`). These tests run
 * that search on every model file, so a change to the Blender script's
 * colours that would lose the paint shows up here, not as an unpainted truck.
 */
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { BODY_YEARS, firstBody, newestBody } from '../src/data/bodies'
import { PRIVATEERS, SPONSORS, TEAM_IDS, TEAMS } from '../src/data/career'
import { CLASSES, type ClassId } from '../src/data/classes'
import {
  DECAL_BANDS, DECAL_PLACES, DEFAULT_LIVERY, DEFAULT_NUMBER, LONGLIGHT_LIVERY, MODEL_BOARD, MODEL_PAINT, MODEL_STRIPE, PAINTS, PRIVATEER_COLOURS, SUPPORTER_STICKER,
  TEAM_COLOURS, type Livery, type SideRect,
} from '../src/data/livery'
import { RIVALS } from '../src/data/raids'
import { t } from '../src/data/strings'
import { newSave, readSave } from '../src/persist/save'
import { cornerKind, KIND, liveryLooks } from '../src/render/livery'
import { buyTruck, newCareer, sponsorName, type CareerState } from '../src/sim/career'
import { earnedStickers, playerPaint, privateerPaint, rivalPaint, teamPaint, tidyLivery } from '../src/sim/livery'

// ── Reading the models (as tests/models.test.ts does) ──

interface Gltf {
  nodes: { name?: string; mesh?: number }[]
  meshes: { primitives: { attributes: Record<string, number>; material?: number }[] }[]
  materials: { name?: string }[]
  accessors: { bufferView: number; byteOffset?: number; componentType: number; count: number; type: string; normalized?: boolean }[]
  bufferViews: { byteOffset?: number; byteStride?: number }[]
}

function readModel(path: string): { doc: Gltf; bin: Buffer } {
  const buf = gunzipSync(readFileSync(path))
  const length = buf.readUInt32LE(12)
  const doc = JSON.parse(buf.subarray(20, 20 + length).toString('utf8')) as Gltf
  return { doc, bin: buf.subarray(28 + length) }
}

function numbers(doc: Gltf, bin: Buffer, index: number): number[][] {
  const a = doc.accessors[index]!
  const v = doc.bufferViews[a.bufferView]!
  const width = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }[a.type]!
  const size = a.componentType === 5126 ? 4 : 2
  const stride = v.byteStride ?? size * width
  const at = (v.byteOffset ?? 0) + (a.byteOffset ?? 0)
  const out: number[][] = []
  for (let k = 0; k < a.count; k++) {
    const row: number[] = []
    for (let c = 0; c < width; c++) {
      const p = at + k * stride + c * size
      row.push(a.componentType === 5126 ? bin.readFloatLE(p) : bin.readUInt16LE(p) / 65535)
    }
    out.push(row)
  }
  return out
}

/** Every body's file name: a class's first is in the truck's own model, the newer ones have their own (src/data/bodies.ts). */
const BODIES = CLASSES.flatMap(({ id }) => BODY_YEARS[id].map((year) => ({ cls: id, file: year === firstBody(id) ? `truck-${id}` : `body-${id}-${year}` })))

/** Each corner of the body shell's painted mesh: what it is, where, and which way it faces. */
function shellCorners(cls: ClassId, file: string) {
  const { doc, bin } = readModel(`public/models/${file}.glb.gz`)
  const node = doc.nodes.find((n) => n.name === 'BodyShell')!
  const truck = doc.materials.findIndex((m) => m.name === 'Truck')
  const looks = liveryLooks(cls)
  const out: { kind: number; pos: number[]; normal: number[] }[] = []
  for (const prim of doc.meshes[node.mesh!]!.primitives) {
    if (prim.material !== truck) continue
    const col = numbers(doc, bin, prim.attributes.COLOR_0!)
    const uv = numbers(doc, bin, prim.attributes.TEXCOORD_0!)
    const pos = numbers(doc, bin, prim.attributes.POSITION!)
    const nor = numbers(doc, bin, prim.attributes.NORMAL!)
    col.forEach((c, i) => out.push({ kind: cornerKind(c[0]!, c[1]!, c[2]!, uv[i]![0]!, uv[i]![1]!, looks), pos: pos[i]!, normal: nor[i]! }))
  }
  return out
}

const inside = (r: SideRect, f: SideRect) => r.x0 >= f.x0 && r.x1 <= f.x1 && r.y0 >= f.y0 && r.y1 <= f.y1
const overlaps = (a: SideRect, b: SideRect) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1

describe('finding the paint on the models', () => {
  for (const { cls, file } of BODIES) {
    for (const build of ['', '-lite'] as const) {
      it(`${file}${build}: body, trim, stripe and both number boards are found`, () => {
        const corners = shellCorners(cls, file + build)
        const count = (k: number) => corners.filter((x) => x.kind === k).length
        expect(count(KIND.body)).toBeGreaterThan(200)
        expect(count(KIND.trim)).toBeGreaterThan(200)
        expect(count(KIND.stripe)).toBeGreaterThan(20)
        expect(count(KIND.board)).toBeGreaterThan(20)
        for (const side of [-1, 1]) {
          const board = corners.filter((x) => x.kind === KIND.board && x.normal[2]! * side > 0.7)
          expect(board.length, side > 0 ? 'right board' : 'left board').toBeGreaterThan(4)
          // The board sits inside the stickers' picture, clear of the other stickers.
          const xs = board.map((x) => x.pos[0]!)
          const ys = board.map((x) => x.pos[1]!)
          const rect = { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) }
          const places = DECAL_PLACES[cls]
          expect(inside(rect, places.frame)).toBe(true)
          if (places.title) expect(overlaps(rect, places.title)).toBe(false)
          for (const s of places.stickers) expect(overlaps(rect, s)).toBe(false)
        }
      })
    }
  }

  it('the colours it looks for are the ones the Blender script paints', () => {
    const script = readFileSync('scripts/blender/make-trucks.py', 'utf8')
    for (const c of CLASSES) {
      const m = new RegExp(`'${c.id}': dict\\([^)]*paint='(#[0-9A-F]{6})', trim='(#[0-9A-F]{6})'\\)`, 's').exec(script)
      expect(m, c.id).not.toBeNull()
      expect(MODEL_PAINT[c.id]).toEqual({ body: m![1], trim: m![2] })
    }
    expect(script).toContain(`'Magenta': ('${MODEL_STRIPE}', 'gloss')`)
    expect(script).toContain(`'Board': ('${MODEL_BOARD}', 'matte')`)
  })

  it('the frame, title, stickers and roof fit each class, and the bands fill the picture', () => {
    for (const c of CLASSES) {
      const p = DECAL_PLACES[c.id]
      if (p.title) expect(inside(p.title, p.frame)).toBe(true)
      for (const s of p.stickers) {
        expect(inside(s, p.frame)).toBe(true)
        if (p.title) expect(overlaps(s, p.title)).toBe(false)
      }
      expect(p.roof.x1).toBeGreaterThan(p.roof.x0)
      expect(p.roof.z1).toBeGreaterThan(p.roof.z0)
    }
    expect(DECAL_BANDS.right[0]).toBe(0)
    expect(DECAL_BANDS.right[1]).toBe(DECAL_BANDS.left[0])
    expect(DECAL_BANDS.left[1]).toBe(DECAL_BANDS.roof[0])
    expect(DECAL_BANDS.roof[1]).toBe(1)
  })
})

describe('stickers come with sponsors', () => {
  const career = (rep: number, longOne: number[] = []) => ({ ...newCareer(7), rep, longOne })

  it('none without a career, or before the first sponsor', () => {
    expect(earnedStickers(null)).toEqual([])
    expect(earnedStickers(career(SPONSORS[0]!.rep - 1))).toEqual([])
  })

  it('each sponsor signed puts a sticker on; the best is the title, the older ones stay small', () => {
    const c = career(SPONSORS[1]!.rep)
    const s = earnedStickers(c)
    expect(s.map((x) => x.text)).toEqual([t(sponsorName(c, SPONSORS[1]!)), t(sponsorName(c, SPONSORS[0]!))])
    expect(s.map((x) => x.title)).toEqual([true, false])
    const paint = playerPaint(DEFAULT_LIVERY, 'light4x4', 1985, c)
    expect(paint.title).toBe(s[0]!.text)
    expect(paint.stickers).toEqual([s[1]!.text])
  })

  it('a Long One win adds a sticker, and small stickers peel off but the title stays', () => {
    const c = career(SPONSORS[2]!.rep, [1999])
    const s = earnedStickers(c)
    expect(s).toHaveLength(4)
    expect(s.at(-1)!.id).toBe('longOne:1999')
    const peeled = { ...DEFAULT_LIVERY, peeled: s.map((x) => x.id) }
    const paint = playerPaint(peeled, 'heavy', 1985, c)
    expect(paint.title).toBe(s[0]!.text)
    expect(paint.stickers).toEqual([])
  })

  it('a Longlight Supporter gets the Supporter sticker, which peels off too', () => {
    expect(playerPaint(DEFAULT_LIVERY, 'sxs', 2005, null).supporter).toBe(false)
    expect(playerPaint(DEFAULT_LIVERY, 'sxs', 2005, null, true).supporter).toBe(true)
    expect(playerPaint({ ...DEFAULT_LIVERY, peeled: [SUPPORTER_STICKER] }, 'sxs', 2005, null, true).supporter).toBe(false)
  })
})

describe('Longlight Supporter colours', () => {
  it('the Longlight livery uses real paints, and a saved Supporter colour survives the tidy', () => {
    for (const id of Object.values(LONGLIGHT_LIVERY)) expect(PAINTS.some((p) => p.id === id)).toBe(true)
    expect(PAINTS.filter((p) => p.supporter).map((p) => p.id)).toEqual(['llPurple', 'llClay', 'llLilac'])
    expect(tidyLivery({ body: 'llPurple', trim: 'birch', stripe: 'llClay' })).toMatchObject(LONGLIGHT_LIVERY)
  })
})

describe('your paint', () => {
  it('starts as the factory colours with the class number', () => {
    for (const c of CLASSES) {
      const p = playerPaint(DEFAULT_LIVERY, c.id, 2025, null)
      expect(p.body).toBe(MODEL_PAINT[c.id].body)
      expect(p.trim).toBe(MODEL_PAINT[c.id].trim)
      expect(p.stripe).toBe(MODEL_STRIPE)
      expect(p.number).toBe(DEFAULT_NUMBER[c.id])
      expect(p.title).toBeNull()
    }
  })

  it('the default numbers clash with no rival in their class', () => {
    for (const c of CLASSES) {
      const teams = TEAM_IDS.flatMap((id) => TEAMS[id].classes)
      const taken = [...RIVALS, ...PRIVATEERS, ...teams].filter((r) => r.cls === c.id).map((r) => r.number)
      expect(taken).not.toContain(DEFAULT_NUMBER[c.id])
    }
  })

  it('takes the picked colours, finish and number', () => {
    const p = playerPaint({ body: 'silver', trim: 'black', stripe: 'signal', number: 88, peeled: [], bodies: {} }, 'sxs', 2005, null)
    expect(p).toMatchObject({ body: '#A4A9AF', bodyFinish: 'metal', trim: '#1D1E20', trimFinish: 'matte', stripe: '#C0262D', number: 88 })
  })

  it('a saved livery is tidied: junk goes back to the factory', () => {
    expect(tidyLivery(undefined)).toEqual(DEFAULT_LIVERY)
    expect(tidyLivery({ body: 'tartan', trim: 'rust', stripe: 7, number: 1000, peeled: ['sponsor:0', 3] }))
      .toEqual({ body: 'factory', trim: 'rust', stripe: 'factory', number: null, peeled: ['sponsor:0'], bodies: {} })
    expect(tidyLivery({ number: 0 }).number).toBeNull()
    expect(tidyLivery({ number: 12.5 }).number).toBeNull()
  })

  it('is kept in the garage save, and older saves get the factory paint', () => {
    const save = newSave()
    expect(save.livery).toEqual(DEFAULT_LIVERY)
    save.livery = { body: 'rally', trim: 'graphite', stripe: 'mustard', number: 22, peeled: ['longOne:1999'], bodies: { heavy: 1999 } }
    expect(readSave(JSON.parse(JSON.stringify(save))).livery).toEqual(save.livery)
    const old = JSON.parse(JSON.stringify(newSave())) as Record<string, unknown>
    delete old.livery
    expect(readSave(old).livery).toEqual(DEFAULT_LIVERY)
  })

  it('every paint has a name in words and a real colour', () => {
    for (const p of PAINTS) {
      expect(t(p.name)).not.toBe(p.name)
      expect(p.hex).toMatch(/^#[0-9A-F]{6}$/)
    }
    expect(new Set(PAINTS.map((p) => p.hex)).size).toBe(PAINTS.length)
  })
})

describe('rival colours', () => {
  it('each works team has its own body colour and its name along the side', () => {
    const bodies = TEAM_IDS.map((id) => TEAM_COLOURS[id].body)
    expect(new Set(bodies).size).toBe(TEAM_IDS.length)
    // None in your truck's factory birch, so you can tell yours apart.
    expect(bodies).not.toContain('birch')
    for (const id of TEAM_IDS) {
      const p = teamPaint(id, 7, 'heavy', 2000)
      expect(p.title).toBe(t(`team.${id}`))
      expect(p.number).toBe(7)
    }
  })

  it('every rival in a raid field gets paint: works teams theirs, privateers by number with no name', () => {
    for (const r of RIVALS) {
      const p = rivalPaint(r, 'light4x4', 2000)
      expect(p.number).toBe(r.number)
      if (r.team === 'team.privateer') expect(p.title).toBeNull()
      else expect(p.title).toBe(t(r.team))
    }
    for (const n of [31, 47, 58, 512, 518, 527, 318, 322, 326]) {
      const p = privateerPaint(n, 'sxs', 2010)
      expect(PRIVATEER_COLOURS.map((id) => PAINTS.find((x) => x.id === id)!.hex)).toContain(p.body)
    }
  })
})

describe('bodies over the years', () => {
  const bodyOf = (l: Livery, cls: ClassId, year: number, c: CareerState | null = null) => playerPaint(l, cls, year, c).bodyYear
  const owner = (year: number) => {
    const c = { ...newCareer(7), year, money: 1e6 }
    buyTruck(c, 'light4x4')
    return c
  }

  it('the newest body for a year, and the first one before any is out', () => {
    expect(BODY_YEARS.light4x4.map((y) => newestBody('light4x4', y))).toEqual(BODY_YEARS.light4x4)
    expect(newestBody('light4x4', 1996)).toBe(1985)
    expect(newestBody('heavy', 2025)).toBe(2013)
    expect(newestBody('sxs', 1985)).toBe(2005)
  })

  it('a free play truck goes with the year; a career truck keeps the body of the year it was bought', () => {
    expect(bodyOf(DEFAULT_LIVERY, 'light4x4', 2003)).toBe(1997)
    const c = owner(1990)
    c.year = 2020
    expect(bodyOf(DEFAULT_LIVERY, 'light4x4', 2020, c)).toBe(1985)
    expect(bodyOf(DEFAULT_LIVERY, 'heavy', 2020, c)).toBe(2013)
  })

  it('a body you pick stays on, but never before it was out', () => {
    const l = { ...DEFAULT_LIVERY, bodies: { light4x4: 1997 } }
    expect(bodyOf(l, 'light4x4', 2020)).toBe(1997)
    expect(bodyOf(l, 'light4x4', 1990)).toBe(1985)
    expect(bodyOf(l, 'light4x4', 2020, owner(1990))).toBe(1997)
  })

  it('works teams run the newest body, and privateers a mix of old and new', () => {
    expect(teamPaint('brannigan', 7, 'heavy', 2013).bodyYear).toBe(2013)
    const seen = new Set([31, 47, 58].map((n) => privateerPaint(n, 'light4x4', 2015).bodyYear))
    expect(seen.size).toBeGreaterThan(1)
  })

  it('only real bodies come out of a save', () => {
    expect(tidyLivery({ bodies: { light4x4: 1998, heavy: 2013, sxs: '2015', tank: 1985 } }).bodies).toEqual({ heavy: 2013 })
    expect(tidyLivery({ bodies: 5 }).bodies).toEqual({})
  })

  it('a career truck from before the bodies came keeps the look it had', () => {
    const save = newSave()
    save.career = owner(2012)
    expect(readSave(JSON.parse(JSON.stringify(save))).livery.bodies).toEqual({})
    const old = JSON.parse(JSON.stringify(save)) as { livery?: { bodies?: unknown } }
    delete old.livery!.bodies
    expect(readSave(old).livery.bodies).toEqual({ light4x4: 1985 })
    delete old.livery
    expect(readSave(old).livery.bodies).toEqual({ light4x4: 1985 })
  })
})
