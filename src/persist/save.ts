/**
 * What a garage slot holds (plan PR 8), and how a stored or pasted save is
 * checked before the game trusts it.
 *
 * A save is plain JSON: the build for each class, the class on the bench,
 * the year, the raid in progress (if any), the last run on each rig (the
 * ghosts) and the career (format 2, plan PR 9; format 3 has six raids a year). Save codes leave the ghosts out (`leanSave`) because they're big
 * and only there for comparing runs.
 *
 * `readSave` takes anything (a slot from storage, an unpacked save code)
 * and either returns a save the game can load or throws SaveFormatError.
 * It moves old formats up to the newest one first, so a save made by an
 * older version of Bump Stop still loads. Pure: no DOM, no storage.
 */
import { CALENDAR, CAREER, QUIRK_IDS, TEAM_IDS, UPGRADES, type QuirkId, type UpgradeId } from '../data/career'
import { GRUDGE } from '../data/grudges'
import { firstBody } from '../data/bodies'
import { DEFAULT_LIVERY, NUMBER_RANGE, type Livery } from '../data/livery'
import { tidyLivery } from '../sim/livery'
import { CLASSES, type ClassId } from '../data/classes'
import { AXLE_KEYS, KITS, type TruckBuild } from '../data/kit'
import { LOGBOOK } from '../data/logbook'
import { FIRST_YEAR, LAST_YEAR, SLOTS } from '../data/parts'
import { DRIVER_IDS, RAIDS, type DriverId, type RaidId, type Rival } from '../data/raids'
import { SAVE } from '../data/save'
import { FAILURE_KINDS, type FailureKind } from '../data/wear'
import { WEATHER_IDS } from '../data/weather'
import { findPart, fitsClass, stockBuild, tidyBuild } from '../sim/build'
import { tidyLoad } from '../sim/load'
import type { CareerJob, CareerState, Contract, LongOneStory, NewsItem } from '../sim/career'
import type { EventEntry, EventSeason } from '../sim/careerEvents'
import { CONTEST_IDS, ROUNDS, type ContestId } from '../data/contests'
import type { CareerHall, DriverTally, RivalTally, SeasonLine } from '../sim/hall'
import { RECOVERY_TOOLS, STUCK_KINDS, type RecoveryTool, type StuckKind } from '../data/recovery'
import { MOMENT_KINDS, newLog, tidyLogs, type TruckLog, type TruckMoment } from '../sim/logbook'
import type { RaidState } from '../sim/raid'
import { newCondition } from '../sim/condition'
import { COND_PARTS } from '../data/condition'
import { UNDER_PARTS, type UnderPart } from '../data/underside'
import { newUnderside } from '../sim/underside'
import { teamsForYear, type TeamGarage } from '../sim/teams'

export interface GarageSave {
  /** The save format (`SAVE.version`). */
  v: number
  /** The class on the bench. */
  cls: ClassId
  /** The year the shop's parts list is set to. */
  year: number
  /** One build per class. */
  builds: Record<ClassId, TruckBuild>
  /** The raid in progress or just finished, saved each morning, each night and at the end. */
  raid: RaidState | null
  /** The last run on each rig (`<class>:<rig>`), for the ghost line. Only the shop reads these. */
  ghosts: Record<string, unknown>
  /** The career (plan PR 9, save format 2), or null if this garage hasn't started one. */
  career: CareerState | null
  /**
   * The paint shop's pick: colours, race number, peeled stickers (liveries,
   * 29 November 2026). Saves from before have none and get the factory
   * paint; no new save format, since an older Bump Stop simply ignores it.
   */
  livery: Livery
}

/** Why a save couldn't be read: damaged or not a save at all ('bad'), or made by a newer Bump Stop ('future'). */
export class SaveFormatError extends Error {
  constructor(
    readonly kind: 'bad' | 'future',
    message: string,
  ) {
    super(message)
    this.name = 'SaveFormatError'
  }
}

const CLASS_IDS = CLASSES.map((c) => c.id)

/** A fresh garage: stock builds, the first class, the first year. */
export function newSave(): GarageSave {
  return {
    v: SAVE.version,
    cls: CLASS_IDS[0]!,
    year: FIRST_YEAR,
    builds: Object.fromEntries(CLASS_IDS.map((c) => [c, stockBuild(c)])) as Record<ClassId, TruckBuild>,
    raid: null,
    ghosts: {},
    career: null,
    livery: { ...DEFAULT_LIVERY, peeled: [], bodies: {} },
  }
}

/** The save without the rig ghosts: what a save code carries. */
export function leanSave(save: GarageSave): GarageSave {
  return { ...save, ghosts: {} }
}

/**
 * Has the player done anything worth keeping? Asking the browser to keep our
 * storage, and the backup reminder, both wait for this.
 */
export function hasProgress(save: GarageSave): boolean {
  if (save.raid || save.career || Object.keys(save.ghosts).length > 0 || save.year !== FIRST_YEAR) return true
  if (JSON.stringify(save.livery) !== JSON.stringify(DEFAULT_LIVERY)) return true
  return CLASS_IDS.some((c) => JSON.stringify(save.builds[c]) !== JSON.stringify(stockBuild(c)))
}

/**
 * Whether the garage holds enough to be worth a backup reminder: a career
 * that has finished its first job (a raid of its own or a privateer's), or,
 * in free play, a raid under way or a best run kept as a ghost. Less than
 * that (a career just started, a few sliders moved) isn't worth nagging
 * about yet (polish pack, 1 December 2026). `hasProgress` still guards
 * against overwriting anything at all.
 */
export function worthBackingUp(save: GarageSave): boolean {
  if (save.career) return save.career.stats.raids + save.career.stats.contracts > 0
  return save.raid !== null || Object.keys(save.ghosts).length > 0
}

// ── Checking ──

function fail(why: string): never {
  throw new SaveFormatError('bad', why)
}

function isObj(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)

function finite(v: unknown, what: string): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) fail(`${what} is not a number`)
  return v
}

/** A truck's race number: a whole number in the range the livery allows (it picks the paint, so an odd one breaks it). */
function truckNumber(v: unknown, what: string): number {
  const n = finite(v, what)
  if (!Number.isInteger(n) || n < NUMBER_RANGE.min || n > NUMBER_RANGE.max) fail(`${what} is out of range`)
  return n
}

function arrayOf(v: unknown, what: string, length?: number): unknown[] {
  if (!Array.isArray(v)) fail(`${what} is not a list`)
  if (length !== undefined && v.length !== length) fail(`${what} has ${v.length} items, not ${length}`)
  return v
}

/**
 * A build from a save or a build code. Parts that don't exist any more (or
 * don't fit the class) go back to stock, and every setting is pulled inside
 * its range, so an old save never breaks the build screen.
 */
export function readBuild(raw: unknown, cls?: ClassId): TruckBuild {
  if (!isObj(raw)) fail('build is missing')
  const c = raw.cls as ClassId
  if (!CLASS_IDS.includes(c)) fail('build has an unknown class')
  if (cls && c !== cls) fail('build is filed under the wrong class')
  const stock = KITS[c].stock
  const parts = isObj(raw.parts) ? raw.parts : fail('build has no parts')
  const out: TruckBuild = { cls: c, parts: { ...stock.parts }, front: { ...stock.front }, rear: { ...stock.rear } }
  for (const slot of SLOTS) {
    const id = parts[slot]
    const part = typeof id === 'string' ? findPart(id) : undefined
    if (part && part.slot === slot && fitsClass(part, c)) out.parts[slot] = part.id
  }
  for (const end of ['front', 'rear'] as const) {
    const axle = isObj(raw[end]) ? raw[end] : fail(`build has no ${end} settings`)
    for (const key of AXLE_KEYS) out[end][key] = finite(axle[key], `${end} ${key}`)
  }
  // Weight and balance (27 November 2026): a build saved before it has no load, which is the stock load.
  // Anything odd in it goes back to stock (`tidyLoad`) rather than failing the whole save.
  if (isObj(raw.load)) out.load = tidyLoad(raw.load)
  return tidyBuild(out)
}

function checkFatigue(v: unknown, what: string): void {
  if (!isObj(v)) fail(`${what} is missing`)
  for (const k of ['damage', 'lastTurn', 'extreme', 'dir'] as const) finite(v[k], `${what} ${k}`)
  if (typeof v.fresh !== 'boolean') fail(`${what} fresh is not true or false`)
}

/**
 * The raid in progress. Checked closely enough that the raid screens can't
 * trip over it: the raid and driver exist, the stage and results add up,
 * and the wear has a number everywhere the sim reads one.
 */
function readRaid(raw: unknown): RaidState {
  if (!isObj(raw) || !isObj(raw.entry)) fail('raid is missing its entry')
  const raidId = raw.entry.raid as RaidId
  const raid = Object.hasOwn(RAIDS, raidId) ? RAIDS[raidId] : fail('raid is unknown')
  if (!DRIVER_IDS.includes(raw.entry.driver as never)) fail('raid driver is unknown')
  const build = readBuild(raw.entry.build)
  const stage = finite(raw.stage, 'raid stage')
  if (!Number.isInteger(stage) || stage < 0 || stage > raid.stages.length) fail('raid stage is out of range')
  const phase = raw.phase
  if (phase !== 'morning' && phase !== 'bivouac' && phase !== 'done') fail('raid phase is unknown')
  if ((phase === 'done') !== (stage === raid.stages.length)) fail('raid phase does not match its stage')
  const results = arrayOf(raw.results, 'raid results', stage)
  for (const [n, r] of results.entries()) {
    if (!isObj(r)) fail(`stage ${n + 1} result is missing`)
    finite(r.time, `stage ${n + 1} time`)
    arrayOf(r.paces, `stage ${n + 1} paces`)
    arrayOf(r.stops, `stage ${n + 1} stops`)
    arrayOf(r.rivals, `stage ${n + 1} rivals`)
    // The day's weather (missing in saves from before it came in).
    if (r.weather !== undefined && r.weather !== null) {
      const w = isObj(r.weather) ? r.weather : fail(`stage ${n + 1} weather is not weather`)
      if (!WEATHER_IDS.includes(w.kind as never)) fail(`stage ${n + 1} weather is unknown`)
      for (const k of ['chance', 'from', 'to', 'at'] as const) finite(w[k], `stage ${n + 1} weather ${k}`)
      if (typeof w.comes !== 'boolean') fail(`stage ${n + 1} weather has no answer`)
    }
    // Door rubs on the road (missing in saves from before rivals on stage, v1.37).
    if (r.rubs !== undefined && !(Array.isArray(r.rubs) && r.rubs.every((x) => typeof x === 'string'))) fail(`stage ${n + 1} door rubs are not a list`)
    // A night stage's ruts (missing for daylight stages and in saves from before night stages).
    if (r.night !== undefined) {
      const nt = isObj(r.night) ? r.night : fail(`stage ${n + 1} night is not a night`)
      for (const k of ['dark', 'seen', 'unseen'] as const) finite(nt[k], `stage ${n + 1} night ${k}`)
    }
  }
  const w = isObj(raw.wear) ? raw.wear : fail('raid wear is missing')
  for (const part of ['bottoming', 'mount', 'axle', 'tire'] as const) {
    arrayOf(w[part], `${part} wear`, 4).forEach((f, i) => checkFatigue(f, `${part} wear ${i + 1}`))
  }
  arrayOf(w.frame, 'frame wear', 3).forEach((f, i) => checkFatigue(f, `frame wear ${i + 1}`))
  for (const k of ['spin', 'overRed'] as const) arrayOf(w[k], `${k} wear`, 4).forEach((x) => finite(x, `${k} wear`))
  finite(w.t, 'wear time')
  finite(w.distance, 'wear distance')
  if (w.broken !== null && !isObj(w.broken)) fail('wear broken is not a break')
  const spares = isObj(raw.spares) ? raw.spares : fail('raid spares are missing')
  for (const k of ['tire', 'shock', 'cv'] as const) {
    const n = finite(spares[k], `${k} spares`)
    if (n < 0 || !Number.isInteger(n)) fail(`${k} spares are not a count`)
  }
  const entry: RaidState['entry'] = { raid: raidId, build, driver: raw.entry.driver as RaidState['entry']['driver'] }
  // Career raids (format 2) carry the year's seed, the field and the crew's hours.
  if (raw.entry.seed !== undefined) entry.seed = finite(raw.entry.seed, 'raid seed')
  // This year's route (1.60): older raids have none and carry on over the roads they started on.
  if (raw.entry.route !== undefined) entry.route = finite(raw.entry.route, 'raid route')
  if (raw.entry.hours !== undefined) {
    entry.hours = finite(raw.entry.hours, 'raid hours')
    if (entry.hours <= 0) fail('raid hours are not positive')
  }
  if (raw.entry.field !== undefined) entry.field = arrayOf(raw.entry.field, 'raid field').map((r, i) => readRival(r, i, build.cls))
  if (raw.entry.budget !== undefined) {
    entry.budget = finite(raw.entry.budget, 'raid parts money')
    if (entry.budget < 0) fail('raid parts money is below zero')
  }
  // The garage's late tools (after 1.10): older raids have none, so they carry on as they were.
  if (raw.entry.extraSpares !== undefined) {
    if (!isObj(raw.entry.extraSpares)) fail('raid extra spares are not a list')
    const more = raw.entry.extraSpares
    const extra = { tire: 0, shock: 0, cv: 0 }
    for (const k of ['tire', 'shock', 'cv'] as const) {
      const n = finite(more[k], `${k} extra spares`)
      if (n < 0 || !Number.isInteger(n)) fail(`${k} extra spares are not a count`)
      extra[k] = n
    }
    entry.extraSpares = extra
  }
  for (const k of ['oilWear', 'springSag'] as const) {
    if (raw.entry[k] === undefined) continue
    const v = finite(raw.entry[k], `raid ${k}`)
    if (v <= 0 || v > 1) fail(`raid ${k} is out of range`)
    entry[k] = v
  }
  // Bivouac breakdowns (after 1.2): a raid saved before them has no condition
  // or parts money spent, so it carries on with fresh oil, springs and bushings.
  const cond = newCondition()
  if (raw.cond !== undefined) {
    if (!isObj(raw.cond)) fail('raid condition is not a list')
    const c = raw.cond
    for (const part of COND_PARTS) {
      cond[part] = arrayOf(c[part], `${part} condition`, 2).map((x) => {
        const v = finite(x, `${part} condition`)
        if (v < 0 || v > 1) fail(`${part} condition is out of range`)
        return v
      })
    }
  }
  const spent = raw.spent === undefined ? 0 : finite(raw.spent, 'raid parts money spent')
  if (spent < 0) fail('raid parts money spent is below zero')
  // How the driver slept (1.61): a raid saved before it has an ordinary day.
  if (raw.rest !== undefined && !(finite(raw.rest, 'raid rest') > 0.5 && (raw.rest as number) < 2)) fail('raid rest is out of range')
  // Underside hits (after 1.13): a raid saved before them has no dents under the truck.
  const under = newUnderside()
  if (raw.under !== undefined) {
    if (!isObj(raw.under)) fail('raid underside is not a list')
    for (const part of UNDER_PARTS) {
      const v = finite(raw.under[part], `${part} underside`)
      if (v < 0 || v > 1) fail(`${part} underside is out of range`)
      under[part] = v
    }
  }
  return { ...(raw as unknown as RaidState), entry, cond, spent, under }
}

const TROUBLES = ['fade', 'bottoming', 'mount', 'axle', 'tire', 'stuck', 'lost']

/** A rival entry in a career raid's field. */
function readRival(raw: unknown, i: number, cls: ClassId): Rival {
  const what = `rival ${i + 1}`
  if (!isObj(raw)) fail(`${what} is missing`)
  if (typeof raw.id !== 'string' || typeof raw.team !== 'string' || typeof raw.habit !== 'string') fail(`${what} has no name`)
  if (!raw.team.startsWith('team.') || !raw.habit.startsWith('habit.')) fail(`${what} has an unknown team`)
  if (raw.cls !== cls) fail(`${what} is in the wrong class`)
  truckNumber(raw.number, `${what} number`)
  for (const k of ['pace', 'spread', 'risk'] as const) finite(raw[k], `${what} ${k}`)
  const delay = arrayOf(raw.delay, `${what} delay`, 2).map((x) => finite(x, `${what} delay`))
  const trouble = arrayOf(raw.trouble, `${what} trouble`)
  if (!trouble.length || trouble.some((x) => !TROUBLES.includes(x as string))) fail(`${what} has unknown trouble`)
  const out = { ...(raw as unknown as Rival), delay: delay as [number, number] }
  // Grudges (after 1.35): a driver's name and heat. Older raids have neither; anything odd is dropped, never failing the save.
  if (out.driver !== undefined && !(typeof out.driver === 'string' && (out.driver as string).startsWith('driverName.'))) delete out.driver
  if (out.grudge !== undefined && !(typeof out.grudge === 'number' && Number.isFinite(out.grudge) && out.grudge > 0)) delete out.grudge
  return out
}

// ── The career (format 2) ──

function readContract(raw: unknown): Contract {
  if (!isObj(raw)) fail('contract is missing')
  if (typeof raw.id !== 'string') fail('contract has no id')
  if (!CLASS_IDS.includes(raw.cls as ClassId)) fail('contract has an unknown class')
  if (!DRIVER_IDS.includes(raw.driver as never)) fail('contract driver is unknown')
  truckNumber(raw.number, 'contract number')
  for (const k of ['budget', 'fee', 'rep'] as const) finite(raw[k], `contract ${k}`)
  const bonus = isObj(raw.bonus) ? raw.bonus : fail('contract has no bonus')
  for (const k of ['finish', 'podium', 'win'] as const) finite(bonus[k], `contract ${k} bonus`)
  // The privateer's own changes (playtest, 26 November 2026): older saves have none; unknown ones are dropped.
  if (raw.quirks !== undefined) {
    if (!Array.isArray(raw.quirks)) fail('contract quirks are not a list')
    raw.quirks = raw.quirks.filter((q) => QUIRK_IDS.includes(q as QuirkId))
  }
  return raw as unknown as Contract
}

function readJob(raw: unknown): CareerJob | null {
  if (raw === null || raw === undefined) return null
  if (!isObj(raw)) fail('career job is not a job')
  if (raw.kind === 'own') {
    if (!DRIVER_IDS.includes(raw.driver as never)) fail('career job driver is unknown')
    // What it paid at entry (playtest, 26 November 2026): older saves have none.
    const paid = isObj(raw.paid) && Number.isFinite(raw.paid.entry) && Number.isFinite(raw.paid.sponsor)
      ? { entry: raw.paid.entry as number, sponsor: raw.paid.sponsor as number }
      : undefined
    return paid ? { kind: 'own', driver: raw.driver as DriverId, paid } : { kind: 'own', driver: raw.driver as DriverId }
  }
  if (raw.kind === 'contract') {
    const contract = readContract(raw.contract)
    return { kind: 'contract', contract, build: readBuild(raw.build, contract.cls) }
  }
  fail('career job is unknown')
}

/** The rival teams' trucks. A truck that can't be read is bought again for the year, so the career always carries on. */
function readTeams(raw: unknown, year: number): TeamGarage {
  const fresh = teamsForYear(year)
  if (!isObj(raw)) return fresh
  for (const id of TEAM_IDS) {
    const team = raw[id]
    if (!isObj(team)) continue
    for (const cls of Object.keys(fresh[id]) as ClassId[]) {
      try {
        if (team[cls] !== undefined) fresh[id][cls] = readBuild(team[cls], cls)
      } catch {
        // Keep the fresh truck for this one.
      }
    }
  }
  return fresh
}

const GRUDGE_WHYS = ['bump', 'tookWin', 'beat', 'settled']

/** A grudge news line that names a real driver and says why. */
function grudgeNewsOk(n: Record<string, unknown>): boolean {
  const level = (x: unknown) => typeof x === 'number' && Number.isInteger(x) && x >= 0 && x <= 3
  return typeof n.who === 'string' && typeof n.driver === 'string' && n.driver.startsWith('driverName.')
    && GRUDGE_WHYS.includes(n.why as string) && level(n.from) && level(n.to)
}

/**
 * One line of news, or null if it isn't one the career screen can put into
 * words: every raid, class, team and event it names has to be in the game.
 * A slot that has left the game (light bar, spot lamps and spares, 1.42) is
 * taken off a "copied" line, and the line goes when none are left. A line
 * that got past this used to stop the game starting.
 */
function readNewsLine(n: unknown): NewsItem | null {
  if (!isObj(n) || !isNum(n.year)) return null
  const cls = CLASS_IDS.includes(n.cls as ClassId)
  const raid = typeof n.raid === 'string' && Object.hasOwn(RAIDS, n.raid)
  const contest = CONTEST_IDS.includes(n.contest as ContestId)
  const placed = (n.pos === null || isNum(n.pos)) && isNum(n.of) && isNum(n.money) && isNum(n.rep)
  const line = n as unknown as NewsItem
  switch (n.kind) {
    case 'result':
      return raid && cls && placed ? line : null
    case 'winner':
      return raid && cls && typeof n.who === 'string' ? line : null
    case 'copied': {
      const slots = Array.isArray(n.slots) ? SLOTS.filter((s) => (n.slots as unknown[]).includes(s)) : []
      return TEAM_IDS.includes(n.team as never) && cls && typeof n.from === 'string' && slots.length ? { ...line, slots } as NewsItem : null
    }
    case 'newParts':
      return Array.isArray(n.parts) && n.parts.every((p) => typeof p === 'string') ? line : null
    case 'sponsor':
      return isNum(n.sponsor) ? line : null
    case 'broke':
    case 'longOne':
      return line
    case 'skipped':
      return raid ? line : null
    case 'event':
      return contest && cls && placed && isNum(n.round) ? line : null
    case 'series':
      return contest && cls && typeof n.who === 'string' && isNum(n.points) ? line : null
    case 'grudge':
      return grudgeNewsOk(n) ? line : null
    default:
      return null
  }
}

/**
 * The first Long One win (plan PR 13), for the finale card and the record.
 * Only for reading: one that doesn't add up is dropped rather than failing the save.
 */
function readStory(raw: unknown): { firstLongOne?: LongOneStory } {
  try {
    if (!isObj(raw)) return {}
    const cls = raw.cls as ClassId
    if (!CLASS_IDS.includes(cls) || !DRIVER_IDS.includes(raw.driver as never)) return {}
    const stats = isObj(raw.stats) ? raw.stats : fail('story stats are missing')
    for (const k of ['raids', 'wins', 'podiums', 'contracts'] as const) finite(stats[k], `story ${k}`)
    // The winning truck's parts, checked like any build's.
    const parts = readBuild({ ...stockBuild(cls), parts: raw.parts }, cls).parts
    return {
      firstLongOne: {
        year: finite(raw.year, 'story year'), seasons: finite(raw.seasons, 'story seasons'), cls, driver: raw.driver as DriverId, parts,
        stats: { raids: stats.raids as number, wins: stats.wins as number, podiums: stats.podiums as number, contracts: stats.contracts as number },
      },
    }
  } catch {
    return {}
  }
}

/** A count in the hall of fame: a whole number, never below zero. */
function hallCount(v: unknown, what: string): number {
  const n = finite(v, what)
  if (!Number.isInteger(n) || n < 0) fail(`${what} is not a count`)
  return n
}

function readSeasonLine(raw: unknown): SeasonLine | null {
  try {
    if (!isObj(raw)) return null
    let best: SeasonLine['best'] = null
    if (isObj(raw.best)) {
      const b = raw.best
      if (RAIDS[b.raid as RaidId] && CLASS_IDS.includes(b.cls as ClassId) && (b.job === 'own' || b.job === 'contract')) {
        best = { raid: b.raid as RaidId, cls: b.cls as ClassId, job: b.job, pos: hallCount(b.pos, 'best place'), of: hallCount(b.of, 'best of') }
      }
    }
    return {
      season: hallCount(raw.season, 'season'), year: hallCount(raw.year, 'season year'),
      raids: hallCount(raw.raids, 'season raids'), wins: hallCount(raw.wins, 'season wins'), podiums: hallCount(raw.podiums, 'season podiums'),
      contracts: hallCount(raw.contracts, 'season contracts'), rep: finite(raw.rep, 'season rep'), money: finite(raw.money, 'season money'),
      longOne: raw.longOne === true, best,
    }
  } catch {
    return null
  }
}

/**
 * The hall of fame's record (after 1.2). Only for looking back: a line
 * that doesn't add up is dropped, and a record that can't be read at all
 * starts again from the season the career is in, never failing the save.
 */
function readHall(raw: unknown, season: number): { hall?: CareerHall } {
  if (!isObj(raw)) return {}
  try {
    const from = hallCount(raw.from, 'hall start')
    // One line a season: keep the newest few hundred, so a hand-made code can't fill the slot.
    const seasons = arrayOf(raw.seasons, 'hall seasons').slice(-SAVE.maxHallSeasons).map(readSeasonLine).filter((x): x is SeasonLine => x !== null && x.season <= season)
    const rivals: CareerHall['rivals'] = {}
    if (isObj(raw.rivals)) {
      for (const id of TEAM_IDS) {
        const r = raw.rivals[id]
        if (isObj(r)) rivals[id] = { met: hallCount(r.met, 'rival met'), ahead: hallCount(r.ahead, 'rival ahead'), behind: hallCount(r.behind, 'rival behind') } satisfies RivalTally
      }
    }
    const drivers: CareerHall['drivers'] = {}
    if (isObj(raw.drivers)) {
      for (const id of DRIVER_IDS) {
        const d = raw.drivers[id]
        if (isObj(d)) drivers[id] = { raids: hallCount(d.raids, 'driver raids'), wins: hallCount(d.wins, 'driver wins'), podiums: hallCount(d.podiums, 'driver podiums'), first: hallCount(d.first, 'driver first year') } satisfies DriverTally
      }
    }
    const hall: CareerHall = { from: Math.min(from, season), seasons, rivals, drivers }
    if (raw.ended !== undefined) hall.ended = Math.min(hallCount(raw.ended, 'hall end'), season)
    return { hall }
  } catch {
    return {}
  }
}

/** A whole number of at least 0, or 0 if it isn't one. */
function count(v: unknown): number {
  return typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.floor(v) : 0
}

/**
 * The trucks' logbooks (added after 1.2, with no new save format: a save
 * without them gets a fresh log for the truck it has). Only for reading,
 * like the news: a log or moment that doesn't add up is dropped rather than
 * failing the save.
 */
function isMoment(m: unknown): m is TruckMoment {
  if (!isObj(m) || !MOMENT_KINDS.includes(m.kind as TruckMoment['kind'])) return false
  if (typeof m.raid !== 'string' || !Object.hasOwn(RAIDS, m.raid) || typeof m.year !== 'number') return false
  if (m.kind === 'hit') return UNDER_PARTS.includes(m.part as UnderPart)
  if (m.kind === 'stuck') return STUCK_KINDS.includes(m.how as StuckKind) && (m.fix === 'sweep' || RECOVERY_TOOLS.includes(m.fix as RecoveryTool))
  if (m.kind !== 'broke') return true
  return FAILURE_KINDS.includes(m.part as FailureKind) && Number.isInteger(m.corner) && (m.corner as number) >= -1 && (m.corner as number) <= 3
}

function readTrucks(raw: unknown): TruckLog[] {
  if (!Array.isArray(raw)) return []
  const out: TruckLog[] = []
  for (const x of raw) {
    if (!isObj(x) || !CLASS_IDS.includes(x.cls as ClassId)) continue
    const n = count(x.n)
    const bought = count(x.bought)
    if (n < 1 || bought < FIRST_YEAR) continue
    const log = newLog(n, x.cls as ClassId, bought)
    log.sold = typeof x.sold === 'number' && Number.isFinite(x.sold) ? x.sold : null
    for (const k of ['raids', 'finishes', 'wins', 'podiums', 'longOnes', 'retired', 'km', 'stops', 'parts'] as const) log[k] = k === 'km' ? Math.max(0, Number(x.km) || 0) : count(x[k])
    log.best = typeof x.best === 'number' && Number.isInteger(x.best) && x.best >= 1 ? x.best : null
    log.moments = Array.isArray(x.moments)
      ? x.moments.filter(isMoment).slice(0, LOGBOOK.moments)
      : []
    out.push(log)
  }
  return out
}

function readCareer(raw: unknown): CareerState {
  if (!isObj(raw)) fail('career is missing')
  const year = finite(raw.year, 'career year')
  if (!Number.isInteger(year) || year < FIRST_YEAR || year > LAST_YEAR) fail('career year is out of range')
  const season = finite(raw.season, 'career season')
  if (!Number.isInteger(season) || season < 0) fail('career season is out of range')
  const next = finite(raw.next, 'career next raid')
  if (!Number.isInteger(next) || next < 0 || next >= CALENDAR.length) fail('career next raid is out of range')
  const day = finite(raw.day, 'career day')
  if (day < 1 || day > 366) fail('career day is out of range')
  const upgrades = arrayOf(raw.upgrades, 'career upgrades')
  if (upgrades.some((u) => !UPGRADES.some((x) => x.id === u))) fail('career has an unknown upgrade')
  const stats = isObj(raw.stats) ? raw.stats : fail('career stats are missing')
  for (const k of ['raids', 'wins', 'podiums', 'contracts'] as const) finite(stats[k], `career ${k}`)
  const longOne = arrayOf(raw.longOne, 'career Long One wins').slice(-SAVE.maxLongOneYears).map((y) => finite(y, 'career Long One year'))
  // News is only for reading: anything that doesn't look like news is dropped rather than failing the save.
  // The game keeps the newest `CAREER.logLength` lines (newest first), so no more are read.
  const news = Array.isArray(raw.news)
    ? raw.news.slice(0, CAREER.logLength).map(readNewsLine).filter((n): n is NewsItem => n !== null)
    : []
  const career: CareerState = {
    seed: finite(raw.seed, 'career seed') >>> 0,
    season,
    year,
    day,
    next,
    money: finite(raw.money, 'career money'),
    rep: Math.max(0, finite(raw.rep, 'career reputation')),
    own: raw.own === null || raw.own === undefined ? null : readBuild(raw.own),
    upgrades: [...new Set(upgrades as UpgradeId[])],
    job: readJob(raw.job),
    teams: readTeams(raw.teams, year),
    news,
    longOne,
    ...(raw.firstLongOne === undefined ? {} : readStory(raw.firstLongOne)),
    ...readHall(raw.hall, season),
    stats: { raids: stats.raids as number, wins: stats.wins as number, podiums: stats.podiums as number, contracts: stats.contracts as number },
    trucks: readTrucks(raw.trucks),
    ...readEvents(raw.events, season),
    ...readGrudges(raw.grudges),
    ...readShelf(raw.shelf),
  }
  // Which parts came from an earlier truck (added in 1.62.6.0, with no new save format: a save without it has none).
  // Only parts really on the truck or its shelf count, once each; anything else is dropped, never failing the save.
  if (career.own && Array.isArray(raw.moved)) {
    const listed = raw.moved
    const moved = [...new Set([...Object.values(career.own.parts), ...(career.shelf?.[career.own.cls] ?? [])])].filter((id) => listed.includes(id))
    if (moved.length) career.moved = moved
  }
  // The garage's truck always has a logbook (a save from before logbooks gets a fresh one).
  tidyLogs(career)
  return career
}

/**
 * The parts shelf (added after 1.39, with no new save format: a save without
 * one has an empty shelf). Parts that don't exist or don't come in that
 * class are dropped, and so are repeats, never failing the save.
 */
function readShelf(raw: unknown): { shelf?: Partial<Record<ClassId, string[]>> } {
  if (!isObj(raw)) return {}
  const out: Partial<Record<ClassId, string[]>> = {}
  for (const cls of CLASS_IDS) {
    const list = raw[cls]
    if (!Array.isArray(list)) continue
    const ids = [...new Set(list.filter((id): id is string => {
      const part = typeof id === 'string' ? findPart(id) : undefined
      return part !== undefined && fitsClass(part, cls)
    }))]
    if (ids.length) out[cls] = ids
  }
  return Object.keys(out).length ? { shelf: out } : {}
}

/**
 * Rival drivers' grudges (added after 1.35, with no new save format: a save
 * without them starts with nobody holding one). Only team entries' ids with
 * heat above zero are kept; anything else is dropped, never failing the save.
 */
function readGrudges(raw: unknown): { grudges?: Record<string, number> } {
  if (!isObj(raw)) return {}
  const out: Record<string, number> = {}
  for (const [id, h] of Object.entries(raw)) {
    if (!TEAM_IDS.some((t) => id.startsWith(t)) || typeof h !== 'number' || !Number.isFinite(h) || h <= 0) continue
    out[id] = Math.min(GRUDGE.max, h)
  }
  return Object.keys(out).length ? { grudges: out } : {}
}

/**
 * The year's one-day series (added after 1.33, with no new save format: a
 * save without them starts the series fresh). Points that don't add up are
 * dropped; an entry under way that can't be read is dropped too (its fee
 * stays paid), never failing the save.
 */
function readEvents(raw: unknown, season: number): { events?: EventSeason } {
  if (!isObj(raw) || raw.season !== season) return {}
  const done = count(raw.done)
  const events: EventSeason = { season, done: Math.min(done, ROUNDS.length), points: {} }
  if (isObj(raw.points)) {
    for (const id of CONTEST_IDS) {
      const byClass = raw.points[id]
      if (!isObj(byClass)) continue
      for (const cls of CLASS_IDS) {
        const table = byClass[cls]
        if (!isObj(table)) continue
        const out: Record<string, number> = {}
        for (const [who, n] of Object.entries(table)) if (typeof n === 'number' && Number.isFinite(n) && n >= 0) out[who] = n
        ;(events.points[id] ??= {})[cls] = out
      }
    }
  }
  const live = raw.live
  if (isObj(live) && Number.isInteger(live.round) && (live.round as number) >= events.done && (live.round as number) < ROUNDS.length
    && CLASS_IDS.includes(live.cls as ClassId) && DRIVER_IDS.includes(live.driver as DriverId) && Array.isArray(live.scores)
    && live.scores.every((x) => x === null || (typeof x === 'number' && Number.isFinite(x)))) {
    const entry: EventEntry = {
      round: live.round as number, cls: live.cls as ClassId, driver: live.driver as DriverId,
      scores: (live.scores as (number | null)[]).slice(0, 10), breaks: count(live.breaks), paid: Math.max(0, Number(live.paid) || 0),
    }
    events.live = entry
  }
  return { events }
}

/**
 * A format 2 career's next raid, moved onto the six-raid calendar: the same
 * raid if it's still there, otherwise the next one that is. A job already
 * under way at a raid that left the calendar carries on and is settled at
 * that next raid, so nobody loses a truck, a fee or a raid in progress.
 */
function nextOnNewCalendar(oldNext: unknown): unknown {
  if (typeof oldNext !== 'number' || !Number.isInteger(oldNext) || oldNext < 0 || oldNext >= SAVE.calendarV2.length) return oldNext
  for (let k = oldNext; k < SAVE.calendarV2.length; k++) {
    const at = CALENDAR.findIndex((e) => e.raid === SAVE.calendarV2[k])
    if (at >= 0) return at
  }
  return CALENDAR.length - 1
}

/**
 * Move a save made by an older format up one step at a time.
 * - 1 → 2 (plan PR 9): the career arrives; an old garage has none.
 * - 2 → 3 (26 November 2026): six raids a year instead of eight, so the
 *   career's `next` moves onto the new calendar (`nextOnNewCalendar`).
 */
function migrate(input: Record<string, unknown>): Record<string, unknown> {
  let raw = input
  const v = raw.v
  if (typeof v !== 'number' || !Number.isInteger(v) || v < 1) fail('save has no format number')
  if (v > SAVE.version) throw new SaveFormatError('future', 'save is from a newer Bump Stop')
  if (raw.v === 1) raw = { ...raw, v: 2, career: null }
  if (raw.v === 2) raw = { ...raw, v: 3, career: isObj(raw.career) ? { ...raw.career, next: nextOnNewCalendar(raw.career.next) } : raw.career }
  // The next change: `if (raw.v === 2) raw = { ...raw, v: 3, newThing: ... }`, and so on.
  return raw
}

/**
 * The rigs' ghosts and last-run lines, kept as they are (the shop and the
 * ghost reader check each one before use), but only so much of them: a
 * short key, a few hundred entries, and no value nested deeper than a real
 * one could be or holding more numbers than a long run makes. Anything past
 * that is dropped, never failing the save, so a hand-made code can't leave
 * megabytes in a slot or nest so deep that saving it fails.
 */
function readGhosts(raw: unknown): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  if (!isObj(raw)) return out
  let kept = 0
  for (const [key, value] of Object.entries(raw)) {
    if (kept >= SAVE.maxGhosts) break
    if (key.length > SAVE.maxGhostKeyChars || !fitsGhostLimits(value)) continue
    out[key] = value
    kept++
  }
  return out
}

/** Is this value no deeper than `SAVE.maxGhostDepth` and no bigger than `SAVE.maxGhostNodes`? Walked with a list, not recursion, so any depth is safe. */
function fitsGhostLimits(value: unknown): boolean {
  const todo: [unknown, number][] = [[value, 0]]
  let nodes = 0
  while (todo.length) {
    const [v, depth] = todo.pop()!
    if (++nodes > SAVE.maxGhostNodes) return false
    if (typeof v !== 'object' || v === null) continue
    if (depth >= SAVE.maxGhostDepth) return false
    for (const child of Object.values(v)) todo.push([child, depth + 1])
  }
  return true
}

/** Check a stored or pasted save, moving it up to the newest format. Throws SaveFormatError. */
export function readSave(input: unknown): GarageSave {
  if (!isObj(input)) fail('save is not an object')
  const raw = migrate(input)
  const cls = raw.cls as ClassId
  if (!CLASS_IDS.includes(cls)) fail('save has an unknown class')
  const year = finite(raw.year, 'year')
  if (!Number.isInteger(year) || year < FIRST_YEAR || year > LAST_YEAR) fail('year is out of range')
  const builds = isObj(raw.builds) ? raw.builds : fail('save has no builds')
  const out = newSave()
  out.cls = cls
  out.year = year
  for (const c of CLASS_IDS) if (builds[c] !== undefined) out.builds[c] = readBuild(builds[c], c)
  out.raid = raw.raid === null || raw.raid === undefined ? null : readRaid(raw.raid)
  out.ghosts = readGhosts(raw.ghosts)
  out.career = raw.career === null || raw.career === undefined ? null : readCareer(raw.career)
  out.livery = tidyLivery(raw.livery)
  // A truck bought before trucks changed shape over the years (1.51.0.0) keeps the body it has always had.
  const own = out.career?.own
  if (own && !(isObj(raw.livery) && isObj(raw.livery.bodies))) out.livery.bodies = { [own.cls]: firstBody(own.cls) }
  // A career's own raid lives in `raid`: without it, there's no raid to come back to.
  if (out.career?.job?.kind === 'own' && !out.raid) out.career.job = null
  return out
}

