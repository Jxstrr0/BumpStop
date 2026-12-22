/**
 * This year's route (fresh idea 5, 22 December 2026). A career's first season
 * drives the roadbook as written in `RAIDS`; every year after, the organizers
 * move it: the stages come in a new order, about a quarter are swapped for
 * another kind, and the whole raid has more of one rough ground and less of
 * another (`src/data/routes.ts`).
 *
 * What stays: the number of stages, the rest day and the marathon nights, and
 * each day's weather and nightfall, which belong to the date and not the road.
 * So the calendar, a save and the results all still line up.
 *
 * A route is drawn from one number, kept in the raid's entry (`RaidEntry.route`),
 * so a raid carries on over the same roads after a reload. Change how a route is
 * drawn and a raid already under way changes with it.
 */
import { RAIDS, type Raid, type RaidGround, type RaidId, type RaidSegment, type RaidStage } from '../data/raids'
import { ROUTE_GROUNDS, ROUTES } from '../data/routes'
import { stageKm } from './raid'
import { kmOf } from './raidNeeds'
import { Rng } from './rng'

/** The kind of road, without the day it's driven on. */
type Road = Pick<RaidStage, 'tag' | 'segments' | 'ice'>

const isSmooth = (g: RaidGround) => g === 'graded' || g === 'snow'

/** Every kind of road in this raid's season, once each: the raid's own version, or another raid's cut to about this raid's length. */
function roadsFor(raid: Raid): Road[] {
  const usual = raid.stages.reduce((sum, s) => sum + stageKm(s), 0) / raid.stages.length
  const roads = new Map<string, Road>(raid.stages.map((s) => [s.tag, s]))
  // The longest version there is of each: it can be cut down, but not stretched.
  const others = Object.values(RAIDS).filter((r) => r.season === raid.season).flatMap((r) => r.stages).sort((a, b) => stageKm(b) - stageKm(a))
  for (const s of others) {
    const size = Math.min(1, usual / stageKm(s))
    if (!roads.has(s.tag)) roads.set(s.tag, { ...s, segments: s.segments.map((x) => ({ ...x, km: Math.max(1, Math.round(x.km * size)) })) })
  }
  return [...roads.values()]
}

/** More of one ground and less of another, with the smooth road between making up the difference. */
function bend(segments: readonly RaidSegment[], more: RaidGround, less: RaidGround): RaidSegment[] {
  const out = segments.map((s) => ({ ...s }))
  let owed = 0
  for (const s of out) {
    if (s.ground !== more && s.ground !== less) continue
    const km = Math.max(1, Math.round(s.km * (s.ground === more ? ROUTES.more : ROUTES.less)))
    owed += km - s.km
    s.km = km
  }
  const smooth = out.filter((s) => isSmooth(s.ground))
  for (; owed !== 0; owed -= Math.sign(owed)) {
    // Off the longest piece, or onto the shortest. With nothing left to take, the stage is a little longer.
    const s = smooth.reduce((a, b) => (owed > 0 ? b.km > a.km : b.km < a.km) ? b : a)
    if (owed > 0 && s.km <= ROUTES.smooth) break
    s.km -= Math.sign(owed)
  }
  return out
}

/** The same kind of road twice running? */
const repeats = (roads: readonly Road[]) => roads.some((r, i) => i > 0 && r.tag === roads[i - 1]!.tag)

function draw(raid: Raid, route: number): Raid {
  const rng = new Rng(route)
  const roads: Road[] = [...raid.stages]
  const pool = roadsFor(raid)
  const picked = rng.shuffle(roads.map((_, i) => i)).slice(0, Math.max(1, Math.round(roads.length * ROUTES.swap)))
  for (const i of picked) {
    // A kind the raid doesn't have yet, if there is one.
    const fresh = pool.filter((r) => !roads.some((x) => x.tag === r.tag))
    roads[i] = rng.pick(fresh.length ? fresh : pool.filter((r) => r.tag !== roads[i]!.tag))
  }
  let order = rng.shuffle(roads)
  for (let n = 0; n < 40 && repeats(order); n++) order = rng.shuffle(roads)
  const [more, less] = rng.shuffle(ROUTE_GROUNDS[raid.season]) as [RaidGround, RaidGround]
  const stages = raid.stages.map((day, i): RaidStage => {
    const { tag, segments, ice } = order[i]!
    return {
      tag, airC: day.airC, segments: bend(segments, more, less),
      ...(ice ? { ice } : {}), ...(day.dark === undefined ? {} : { dark: day.dark }),
    }
  })
  return { ...raid, route, stages }
}

/** The last few routes drawn: the raid screens ask for the same one many times a second. */
const drawn = new Map<string, Raid>()

/** A raid on this route, or on the roadbook's own when there's none (free play, and a career's first season). */
export function raidOn(raid: RaidId, route: number | undefined): Raid {
  if (route === undefined) return RAIDS[raid]
  const key = `${raid}:${route}`
  let r = drawn.get(key)
  if (!r) {
    if (drawn.size >= 32) drawn.clear()
    drawn.set(key, (r = draw(RAIDS[raid], route)))
  }
  return r
}

/** Rough ground that changed enough since `before` to say so, the biggest change first. */
export function routeChanges(now: Raid, before: Raid): { ground: RaidGround; now: number; before: number }[] {
  const all = [now, before].flatMap((r) => r.stages).flatMap((s) => s.segments).map((x) => x.ground)
  return [...new Set(all)]
    .filter((g) => !isSmooth(g))
    .map((ground) => ({ ground, now: kmOf(now, [ground]), before: kmOf(before, [ground]) }))
    .filter((c) => Math.abs(c.now - c.before) >= ROUTES.tell)
    .sort((x, y) => Math.abs(y.now - y.before) - Math.abs(x.now - x.before))
}
