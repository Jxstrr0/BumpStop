/**
 * Liveries (Kelbo picked them, 29 November 2026): from a garage's paint shop
 * pick, its career and the truck on the bench to the `TruckPaint` the 3D
 * truck wears. Also the rival teams' and privateers' paint, for anyone who
 * draws a rival's truck.
 *
 * Stickers come with sponsors: each sponsor you sign puts their sticker on
 * the truck (the best one you have is the big title sticker along the side;
 * the earlier ones stay on as small stickers), and each Long One win adds
 * one. You can peel any small sticker off; the title sponsor pays for its
 * spot, so it stays.
 */
import { newestBody, BODY_YEARS, PRIVATEER_BODY_AGE } from '../data/bodies'
import { SPONSORS, TEAM_IDS, type TeamId } from '../data/career'
import { CLASSES, type ClassId } from '../data/classes'
import {
  DEFAULT_LIVERY, DEFAULT_NUMBER, MAX_LONG_ONE_STICKERS, MODEL_FINISH, MODEL_PAINT, MODEL_STRIPE, NUMBER_RANGE, PAINT_IDS,
  PRIVATEER_COLOURS, SUPPORTER_STICKER, TEAM_COLOURS, paintById, type Livery, type PaintFinish, type PaintId, type PaintPick, type TruckPaint,
} from '../data/livery'
import { t, tf, type StringKey } from '../data/strings'
import { sponsorName, type CareerState } from './career'
import { ownLog } from './logbook'

// ── Stickers ──

export interface Sticker {
  /** Stays the same for the whole career, for the peeled list: `sponsor:<level>` or `longOne:<year>`. */
  id: string
  text: string
  /** The best sponsor you have: the big sticker, which can't be peeled. */
  title: boolean
}

/** Every sticker the garage has earned so far, the title sponsor first. None without a career. */
export function earnedStickers(c: CareerState | null): Sticker[] {
  if (!c) return []
  const signed = SPONSORS.map((s, k) => ({ s, k })).filter(({ s }) => c.rep >= s.rep)
  const out: Sticker[] = signed.reverse().map(({ s, k }, i) => ({ id: `sponsor:${k}`, text: t(sponsorName(c, s)), title: i === 0 }))
  for (const year of c.longOne.slice(-MAX_LONG_ONE_STICKERS)) {
    out.push({ id: `longOne:${year}`, text: tf('sticker.longOne', { year: String(year) }), title: false })
  }
  return out
}

// ── Your truck ──

function pick(p: PaintPick, factory: string, finish: PaintFinish): { hex: string; finish: PaintFinish } {
  if (p === 'factory') return { hex: factory, finish }
  const paint = paintById(p)
  return { hex: paint.hex, finish: paint.finish }
}

/** Your race number in a class: your own pick, or the class's usual one. */
export function liveryNumber(l: Livery, cls: ClassId): number {
  return l.number ?? DEFAULT_NUMBER[cls]
}

/**
 * The body a class's truck gets from the factory: the newest one out in the
 * year the career bought it, so it keeps its look as the years go by. A truck
 * nobody has bought (free play, the shop) goes with `year`.
 */
export function factoryBody(cls: ClassId, year: number, c: CareerState | null): number {
  const bought = c?.own?.cls === cls ? ownLog(c)?.bought : undefined
  return newestBody(cls, bought ?? year)
}

/** The body your truck wears in a class: the one you've picked, if it's out by `year`, or the factory's. */
function playerBody(l: Livery, cls: ClassId, year: number, c: CareerState | null): number {
  const picked = l.bodies[cls]
  return picked !== undefined && picked <= year ? picked : factoryBody(cls, year, c)
}

/**
 * The paint for your own truck in a class in a year: your livery, with the stickers the
 * career has earned. `supporter` puts the Longlight Supporter sticker on too
 * (unless it's been peeled off): the page asks the account service, the sim
 * only takes the answer.
 */
export function playerPaint(l: Livery, cls: ClassId, year: number, c: CareerState | null, supporter = false): TruckPaint {
  const body = pick(l.body, MODEL_PAINT[cls].body, MODEL_FINISH.body)
  const trim = pick(l.trim, MODEL_PAINT[cls].trim, MODEL_FINISH.trim)
  const stripe = pick(l.stripe, MODEL_STRIPE, MODEL_FINISH.stripe)
  const stickers = earnedStickers(c)
  const title = stickers.find((s) => s.title)
  return {
    bodyYear: playerBody(l, cls, year, c),
    body: body.hex, bodyFinish: body.finish,
    trim: trim.hex, trimFinish: trim.finish,
    stripe: stripe.hex, stripeFinish: stripe.finish,
    number: liveryNumber(l, cls),
    title: title?.text ?? null,
    stickers: stickers.filter((s) => !s.title && !l.peeled.includes(s.id)).map((s) => s.text),
    supporter: supporter && !l.peeled.includes(SUPPORTER_STICKER),
  }
}

// ── Rivals ──

function colours(body: PaintId, trim: PaintId, stripe: PaintId): Pick<TruckPaint, 'body' | 'bodyFinish' | 'trim' | 'trimFinish' | 'stripe' | 'stripeFinish'> {
  const [b, tr, s] = [paintById(body), paintById(trim), paintById(stripe)]
  return { body: b.hex, bodyFinish: b.finish, trim: tr.hex, trimFinish: tr.finish, stripe: s.hex, stripeFinish: s.finish }
}

/** A privateer's truck (or a contract truck you prep for one): its own colours, an older body than the works teams', both picked by its number, and no team name. */
export function privateerPaint(number: number, cls: ClassId, year: number): TruckPaint {
  // A whole, positive index whatever the number is, so an odd one from a save can't miss the list.
  const n = Number.isFinite(number) ? Math.abs(Math.trunc(number)) : 0
  const body = PRIVATEER_COLOURS[n % PRIVATEER_COLOURS.length]!
  const dark = body === 'rust' || body === 'plum' || body === 'rally' || body === 'slate'
  return { ...colours(body, dark ? 'birch' : 'graphite', dark ? 'birch' : 'graphite'), bodyYear: newestBody(cls, year - (n % PRIVATEER_BODY_AGE)), number, title: null, stickers: [] }
}

/** A works team's truck: the newest body, the team's colours, its number, and its name along the side. */
export function teamPaint(team: TeamId, number: number, cls: ClassId, year: number): TruckPaint {
  const c = TEAM_COLOURS[team]
  return { ...colours(c.body, c.trim, c.stripe), bodyYear: newestBody(cls, year), number, title: t(`team.${team}` as StringKey), stickers: [] }
}

/** Any rival in a raid's field (`Rival` in src/data/raids.ts): a works team's paint, or a privateer's. */
export function rivalPaint(r: { team: StringKey; number: number }, cls: ClassId, year: number): TruckPaint {
  const team = TEAM_IDS.find((id) => r.team === `team.${id}`)
  return team ? teamPaint(team, r.number, cls, year) : privateerPaint(r.number, cls, year)
}

// ── Saves ──

function readPick(v: unknown, fallback: PaintPick): PaintPick {
  return v === 'factory' || PAINT_IDS.includes(v as PaintId) ? (v as PaintPick) : fallback
}

function readBodies(raw: unknown): Livery['bodies'] {
  const out: Livery['bodies'] = {}
  if (typeof raw !== 'object' || raw === null) return out
  for (const { id } of CLASSES) {
    const year = (raw as Record<string, unknown>)[id]
    if (typeof year === 'number' && BODY_YEARS[id].includes(year)) out[id] = year
  }
  return out
}

/** A saved livery, tidied: anything missing or unknown goes back to the factory's. */
export function tidyLivery(raw: unknown): Livery {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return { ...DEFAULT_LIVERY, peeled: [], bodies: {} }
  const r = raw as Record<string, unknown>
  const n = r.number
  const number = typeof n === 'number' && Number.isInteger(n) && n >= NUMBER_RANGE.min && n <= NUMBER_RANGE.max ? n : null
  const peeled = Array.isArray(r.peeled) ? r.peeled.filter((p): p is string => typeof p === 'string').slice(0, 20) : []
  return {
    body: readPick(r.body, DEFAULT_LIVERY.body),
    trim: readPick(r.trim, DEFAULT_LIVERY.trim),
    stripe: readPick(r.stripe, DEFAULT_LIVERY.stripe),
    number,
    peeled,
    bodies: readBodies(r.bodies),
  }
}
