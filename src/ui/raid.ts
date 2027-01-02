/**
 * The raid screens (plan PR 7b). One panel that moves through a raid:
 *
 * 1. **Entry:** pick a raid and a driver; the truck is the one on the build
 *    screen (it must pass the build rules).
 * 2. **Morning:** the stage's roadbook, the truck's wear and spares, and the
 *    pace call for the first leg.
 * 3. **The stage**, a leg at a time: the sim drives the leg (about a second
 *    on a phone), then its highlight plays: clips in 3D at true speed (a
 *    break in slow motion), with the live trace of the hottest oil or the
 *    most worn part filling in along the stage, and each stop as it comes.
 *    At each checkpoint: the clock, the place in class, and the next pace call.
 *    Like the test track, the stage takes the whole page (Kelbo asked, 27
 *    November 2026): the 3D highlight fills the screen above the tabs, with
 *    the leg, the hottest oil and the most worn part over it, the last stops
 *    and the skip button along the bottom, and the checkpoint as a card that
 *    comes up from the bottom. "Traces" drops back to the page with the trace
 *    (the same remembered pick as the test track, `fullPage.ts`).
 *    The radio co-driver (Kelbo picked it, 27 November 2026) calls what's
 *    ahead as each clip starts, read from that clip's real road ("Caution.
 *    Big jump. 50."), plus the start, the checkpoints, the finish, stops,
 *    the ice creaking, the weather turning and the shocks warming up. His
 *    words show over the picture too (`src/audio/pacenotes.ts`, `radio.ts`).
 * 4. **Results:** the day's times and the overall standings.
 * 5. **The bivouac:** pick jobs for the night within the hours and spares.
 * 6. **Final results** after the last stage.
 *
 * Saves (plan PR 8): the raid goes into the garage each morning, after each
 * stage and at the end, so a reload comes back to that screen. A reload in
 * the middle of a stage starts that stage again from its morning.
 */
import { clipCall } from '../audio/pacenotes'
import { getRadio } from '../audio/radio'
import { makeSound } from '../audio/sound'
import { CLASSES } from '../data/classes'
import type { TruckPaint } from '../data/livery'
import type { RadioLine } from '../data/radio'
import type { GroundId } from '../data/ground'
import { raidPlace } from '../data/places'
import { SPARES_CARRIED, SPARE_IDS, type SpareId } from '../data/parts'
import { DRIVER_IDS, DRIVERS, FREE_RAID_IDS, JOBS, PACES, RAID, RAIDS, RIVALS, type DriverId, type PaceId, type RaidId, type Rival } from '../data/raids'
import { t, tf, type StringKey } from '../data/strings'
import { COND_PARTS, type CondPart } from '../data/condition'
import type { WeatherId } from '../data/weather'
import type { WearState } from '../sim/wear'
import { UNDER_PARTS } from '../data/underside'
import { guardShare, leakPerKm, stageOutlook } from '../sim/underside'
import { FUEL_STOP } from '../data/load'
import { fuelRangeKm, fuelStops } from '../sim/load'
import { fuelWords } from './loadBlock'
import { hasKit, stuckOutlook } from '../sim/recovery'
import { RECOVERY } from '../data/recovery'
import type { BuiltTruck } from '../sim/build'
import type { Raid } from '../data/raids'
import { checkBuild, partIn } from '../sim/build'
import { conditionEffect, wornTruck } from '../sim/condition'
import { groundsToCheck } from '../sim/paceCheck'
import { driverName } from '../sim/career'
import { ANSWER_EASE, answerCall, type CallAnswer, type RadioAsk, type RadioCall } from '../sim/radioCalls'
import { debrief } from '../sim/debrief'
import { dustBumps, grudgeLevel, raidGrudges } from '../sim/grudges'
import { stageEncounters, type Encounter, type EncounterKind } from '../sim/encounters'
import { KITS, type TruckBuild } from '../data/kit'
import { FAILURES } from '../data/failures'
import { privateerPaint, rivalPaint } from '../sim/livery'
import type { ClassId } from '../data/classes'
import type { RivalShow } from '../render/trackView'
import { raidGrime } from '../sim/grime'
import { dryRuns, restAfter, restMood } from '../sim/nights'
import { NIGHTS } from '../data/nights'
import { legHighlights, type Clip } from '../sim/highlight'
import {
  advanceStage, bivouacHours, bivouacJobs, sweptIn, checkJobs, currentPace, doJobs, easedPace, enterRaid, finishStage, iceAtPace, isCondPart, isMarathonNight, isRestDay, isUnderPart, jobHours, leaveCheckpoint,
  marathonLastNight, marathonTonight, nightSpares,
  nightOutlook, partsBudget, partsMoney, parTime, raidOf, raidTruck, raidWeather, stageKm, standings, startStage,
  type IceNote, type Job, type RaidState, type StageRecord, type StageRun, type Stop,
} from '../sim/raid'
import { forecastAt, forecastWord, weatherOn, type StageWeather } from '../sim/weather'
import { darkAt, darkFrom } from '../sim/night'
import type { BuildStore } from './buildStore'
import { BAND_WORD, bandOf, lineChart, type Band, type LineChart } from './charts'
import { raidNeedsCard } from './raidNeeds'
import { breakMoment } from './breakFeel'
import { el, holdTaps, num, showTabFor } from './dom'
import { setRaidUnderWay } from './events'
import { jumpTo, stopFix } from './fixes'
import { debriefBlock } from './debrief'
import { paceCheckBlock } from './paceCheck'
import { askCard, callText } from './radioAsk'
import { BREAK_RATE, raidView } from './raidView'
import { readFullPage, writeFullPage } from './fullPage'
import { track } from '../analytics'
import { smoothFacts } from '../render/tiers'

const C0 = 273.15
/** Clips shown per leg: about half a minute of highlight. */
const CLIPS_PER_LEG = 7
/** Clips for part of a leg, when the co-driver's question splits it. */
const clipsFor = (share: number) => Math.max(2, Math.round(CLIPS_PER_LEG * share))
/** A break holds on screen this long after its slow-motion replay (s). */
const BREAK_HOLD = 1.8

// ── Words for numbers ──

/** A clock time: 1:04:09. */
export function clock(seconds: number): string {
  const s = Math.max(0, Math.round(seconds))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const sec = s % 60
  return `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`
}

/** Time lost: 4:12 or 1:04:09. */
export function lostTime(seconds: number): string {
  const s = Math.max(0, Math.round(seconds))
  if (s < 3600) return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
  return clock(s)
}

/** Between two pieces of the crew's look at tomorrow's roads, for the screen to answer taps (ms). */
const NIGHT_BREATH_MS = 50

/** Hours of work, short: "1.5", "8". */
const hoursText = (h: number) => num(h, 2).replace(/\.?0+$/, '')

/** What the driver's sleep is worth on the stage up next, at par: "6 min". */
function restTime(s: RaidState, rest: number): string {
  const par = parTime(s.entry.build.cls, raidOf(s).stages[s.stage]!.segments.map((x) => ({ ground: x.ground, length: x.km * 1000 })))
  return tf('night.min', { n: num(Math.max(1, Math.round((Math.abs(rest - 1) * par) / 60))) })
}

/** A gap: +4:12 or +1:04:09. */
export const gap = (seconds: number) => `+${lostTime(seconds)}`

/** 1st, 2nd, 3rd, 4th... (11th, 12th and 13th too). */
export function ordinal(n: number): string {
  const tens = n % 100
  const ones = n % 10
  const suffix = tens >= 11 && tens <= 13 ? 'th' : ones === 1 ? 'st' : ones === 2 ? 'nd' : ones === 3 ? 'rd' : 'th'
  return `${n}${suffix}`
}

/** Where a raid finished, stamped under its heading. The text beside it says the same, so a screen reader skips it. */
export function finishStamp(pos: number, of: number): HTMLElement {
  const place = pos === 1 ? t('feel.winner') : pos <= 3 ? tf('feel.podium', { pos: ordinal(pos) }) : tf('feel.place', { pos: ordinal(pos), n: String(of) })
  const node = el('div', 'finish-stamp fresh', place)
  node.setAttribute('aria-hidden', 'true')
  return node
}

/** A name for an entry in the standings: you, or a rival from the raid's field (the career's teams) or the usual list. */
export function entrantName(who: string, field?: readonly Rival[]): string {
  if (who === 'you') return t('raidUi.you')
  const r = (field ?? RIVALS).find((x) => x.id === who) ?? RIVALS.find((x) => x.id === who)
  if (!r) return who
  // Career teams have a named driver (grudges); privateers and free play go by team and number.
  return r.driver
    ? tf('raidUi.rivalDriverName', { team: t(r.team), n: String(r.number), driver: t(r.driver) })
    : tf('raidUi.rivalName', { team: t(r.team), n: String(r.number) })
}

/** A rival's team and number only ("Tundra Dogs #7"), for a line that names the driver already. */
function teamAndNumber(r: Rival): string {
  return tf('raidUi.rivalName', { team: t(r.team), n: String(r.number) })
}

/** A results table: place, who (with any trouble noted) and the gap to the leader. `you` names the player's line. */
export function raidTable(rows: { who: string; time: number }[], rec: StageRecord | null, field?: readonly Rival[], you?: string): HTMLElement {
  const table = el('table', 'raid-table')
  const lead = rows[0]?.time ?? 0
  rows.forEach((row, k) => {
    const tr = el('tr', row.who === 'you' ? 'you' : '')
    const rival = rec?.rivals.find((x) => x.id === row.who)
    const name = el('td', 'who', row.who === 'you' && you ? you : entrantName(row.who, field))
    if (rival?.trouble) name.append(el('span', 'small rival-note', tf('raidUi.rivalTrouble', { what: t(`raidUi.trouble.${rival.trouble.kind}` as StringKey), lost: lostTime(rival.trouble.lost) })))
    if (rival?.late) name.append(el('span', 'small rival-note', t('raidUi.rivalLate')))
    tr.append(el('td', 'pos', String(k + 1)), name, el('td', 'time', k === 0 ? clock(row.time) : gap(row.time - lead)))
    table.append(tr)
  })
  return table
}

const money = (n: number) => tf('career.money', { n: num(Math.round(n)) })

export function partName(part: Job['part'], index: number): string {
  if (isUnderPart(part)) return t(`raidUi.part.${part}` as StringKey)
  if (isCondPart(part)) return tf(`raidUi.part.${part}` as StringKey, { axle: t(`axleName.${index}` as StringKey) })
  if (part === 'frame') return tf('raidUi.part.frame', { zone: t(`zone.${['front', 'centre', 'rear'][index] ?? 'centre'}` as StringKey) })
  return tf(`raidUi.part.${part}` as StringKey, { corner: t(`cornerName.${index}` as StringKey) })
}

/** The most worn part on the truck right now, for the checkpoint card: which one, and how worn (0 to 1). */
function mostWorn(w: WearState): { part: Job['part']; index: number; damage: number } {
  let best: { part: Job['part']; index: number; damage: number } = { part: 'tire', index: 0, damage: 0 }
  for (const part of ['tire', 'bottoming', 'axle', 'mount', 'frame'] as const) {
    w[part].forEach((f, index) => {
      if (f.damage > best.damage) best = { part, index, damage: f.damage }
    })
  }
  return best
}

/** What tired oil, cracked bushings or sagged springs do to the truck, in plain words. */
function effectText(part: CondPart, value: number): string {
  const e = conditionEffect(part, value)
  if (part === 'oil') return tf('raidUi.effect.oil', { pct: num(e.damping * 100), k: num(e.fadeSooner) })
  if (part === 'bushing') return tf('raidUi.effect.bushing', { pct: num(e.mount * 100) })
  return tf('raidUi.effect.spring', { pct: num(e.travel * 100) })
}

/** " One marathon night with no crew." for a raid that has them (marathon stages), or nothing. */
export function marathonWords(raid: Raid): string {
  const n = raid.marathonAfter?.length ?? 0
  return n === 0 ? '' : ` ${n === 1 ? t('raidUi.marathonLineOne') : tf('raidUi.marathonLine', { n: String(n) })}`
}

export function sparesList(spares: Record<SpareId, number>): string {
  return SPARE_IDS.map((s) => `${spares[s]} ${spares[s] === 1 ? t(`raidUi.spare.${s}` as StringKey) : t(`raidUi.spares.${s}` as StringKey)}`).join(', ')
}

/** One line about a roadside stop: where, what, what the crew did and the time it cost. */
function stopText(st: Stop): string {
  if (isUnderPart(st.kind)) {
    return tf('raidUi.underStop', { km: num(st.at / 1000, 1), part: t(`raidUi.under.${st.kind}` as StringKey), lost: lostTime(st.lost) })
  }
  if (st.kind === 'ice') return tf('raidUi.iceStop', { km: num(st.at / 1000, 1), lost: lostTime(st.lost) })
  if (st.kind === 'slide') {
    if (st.fix === 'dig') return tf('raidUi.slideStop', { km: num(st.at / 1000, 1), lost: lostTime(st.lost) })
    return tf('raidUi.slideStopKit', { km: num(st.at / 1000, 1), out: t(`raidUi.slideOut.${st.fix}` as StringKey), lost: lostTime(st.lost) })
  }
  if (st.kind === 'bogged' || st.kind === 'hungUp') {
    const how = t(`raidUi.stuck.${st.kind}` as StringKey)
    const depth = t(`raidUi.depth.${depthWord(st.depth ?? 0)}` as StringKey)
    if (st.fix === 'sweep') return tf('raidUi.sweepStop', { km: num(st.at / 1000, 1), how, depth })
    return tf('raidUi.stuckStop', { km: num(st.at / 1000, 1), how, depth, out: t(`raidUi.out.${st.fix}` as StringKey), lost: lostTime(st.lost) })
  }
  const where = st.kind === 'frame' ? `, ${t(`zone.${st.zone ?? 'centre'}` as StringKey)}` : `, ${t(`corner.${st.corner}` as StringKey)}`
  const text = tf('raidUi.stopLine', {
    km: num(st.at / 1000, 1),
    what: t(`fail.${st.kind}` as StringKey),
    where: st.kind === 'fade' ? '' : where,
    fix: t(`raidUi.fix.${st.fix}` as StringKey),
    lost: lostTime(st.lost),
  })
  return text + (st.estimated ? t('raidUi.stopLater') : '')
}

/** Where the time went on the leg just driven, a line for each cost: stops, answers on the radio, leaks and fuel. The total comes first when there's more than one. */
export function legTimeLines(r: StageRun): string[] {
  const costs = [
    ...r.stops.filter((st) => st.leg === r.leg).map((st) => ({ at: st.at, lost: st.lost, text: stopText(st) })),
    ...r.calls.filter((c) => c.leg === r.leg && c.lost > 0).map((c) => ({ at: c.at, lost: c.lost, text: callText(c) })),
  ].sort((a, b) => a.at - b.at)
  const leak = r.leak - r.legFrom.leak
  if (leak >= 1) costs.push({ at: r.at, lost: leak, text: tf('raidUi.leakLine', { lost: lostTime(leak) }) })
  const fuel = r.fuel - r.legFrom.fuel
  if (fuel > 0) costs.push({ at: r.at, lost: fuel, text: tf('raidUi.fuelLine', { n: String(r.fuelStops - r.legFrom.fuelStops), lost: lostTime(fuel) }) })
  const lines = costs.map((c) => c.text)
  if (costs.length > 1) lines.unshift(tf('raidUi.cpLost', { lost: lostTime(costs.reduce((sum, c) => sum + c.lost, 0)) }))
  return lines
}

/** The stage log's line for meeting a rival on the road (rivals on stage). */
function meetText(e: Encounter, field?: readonly Rival[]): string {
  const what = e.trouble ? t(`raidUi.trouble.${e.trouble}` as StringKey) : ''
  return tf(`raidUi.meet.${e.kind}` as StringKey, { km: num(e.at / 1000, 1), who: entrantName(e.id, field), what })
}

/** What the co-driver says as a meeting's clip starts. */
const MEET_CALL: Readonly<Record<EncounterKind, RadioLine>> = {
  pass: 'truckAhead',
  rub: 'truckAhead',
  passedBy: 'truckBehind',
  stopped: 'truckStopped',
}

/** What a rival's truck wears: its body, and the team's colours, number and name, or a privateer's own paint (`src/sim/livery.ts`). */
function meetPaint(e: Encounter, cls: ClassId, year: number, field: readonly Rival[] | undefined): TruckPaint {
  const who = (field ?? RIVALS).find((x) => x.id === e.id) ?? RIVALS.find((x) => x.id === e.id)
  return who ? rivalPaint(who, cls, year) : privateerPaint(Number(/\d+/.exec(e.id)?.[0] ?? 0), cls, year)
}

/**
 * A rival truck for the 3D: its paint, the class's stock truck
 * (the field's own builds aren't kept with the raid), and for a stopped one
 * what broke, on the side that faces the road.
 */
function rivalShowFor(e: Encounter, cls: ClassId, paint: TruckPaint, onLevel: () => void): RivalShow {
  const broken = e.kind !== 'stopped' || !e.trouble ? null
    : e.trouble === 'tire' || e.trouble === 'axle' || e.trouble === 'mount' ? { corner: 0, kind: e.trouble }
      : e.trouble === 'bottoming' ? { corner: 2, kind: 'mount' as const }
        : e.trouble === 'fade' ? { corner: 2, kind: 'fade' as const }
          : null
  return { kind: e.kind, paint, parts: KITS[cls].stock.parts, stance: { front: 0, rear: 0 }, broken, onLevel }
}

/** How badly stuck, in a word: the shovel reaches the shallow ones, boards or a jack the middling ones. */
function depthWord(depth: number): 'light' | 'proper' | 'deep' {
  return depth <= RECOVERY.reach.shovel.bogged ? 'light' : depth <= RECOVERY.reach.boards.bogged ? 'proper' : 'deep'
}

/** Upper case first letter, for a name that starts a sentence. */
const upFirst = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)
/** Lower case first letter only ("Stronger axles or CVs"), for a name inside a sentence. */
export const lowFirst = (text: string) => text.charAt(0).toLowerCase() + text.slice(1)

/** The truck's guards as words in a sentence ("the skid plates"), or null with none. */
function guardWords(truck: BuiltTruck): string | null {
  const id = partIn(truck.build, 'protection').id
  return guardShare(truck) > 0 ? t(`raidUi.guards.${id}` as StringKey) : null
}

/** The studio's tip page, linked from the final results. */
const SUPPORT_URL = 'https://longlight.games/support.html'

/** Below this many rocks reaching the underside (before the guards) over a raid, it counts as smooth. */
const SMOOTH_RAID = 0.8

/**
 * What the rocks will do to this truck over a raid at Steady, for the entry
 * cards (underside hits): how many get past its guards, or that the raid is
 * smooth enough to leave them off. Colours follow the trace rule.
 */
export function raidRockLine(truck: BuiltTruck, raid: Raid): HTMLElement {
  const all = raid.stages.flatMap((st) => st.segments)
  const pass = 1 - guardShare(truck)
  const through = stageOutlook(truck, all, 'steady')
  // Rocks reaching the underside before the guards (armour still lets some through, so this never divides by 0).
  const raw = through / pass
  if (raw < SMOOTH_RAID) return el('p', 'small cool-text', t('raidUi.underSmooth'))
  const guards = guardWords(truck)
  const n = num(through, through < 10 ? 1 : 0)
  const text = guards ? tf('raidUi.underRaid', { n, guards }) : tf('raidUi.underRaidBare', { n })
  return el('p', `small ${bandOf(through, 1, 3)}-text`, text)
}

/** Below this many times stuck over a raid at Steady, the raid counts as firm ground. */
const FIRM_RAID = 0.15

/**
 * Getting stuck over a raid at Steady, for the entry cards (recovery kit):
 * how often, and how many of those the truck's kit (or the shovel alone)
 * couldn't reach, so the sweep truck would tow it out and the stage is lost.
 * Clear weather: a thaw or a whiteout makes it worse. Colours follow the trace rule.
 */
export function raidStuckLine(truck: BuiltTruck, raid: Raid): HTMLElement {
  const o = stuckOutlook(truck, raid.stages.flatMap((st) => st.segments), 'steady')
  if (o.stuck < FIRM_RAID) return el('p', 'small cool-text', t('raidUi.stuckFirm'))
  const vars = { n: chanceOf(o.stuck), tows: chanceOf(o.tows) }
  return el('p', `small ${bandOf(o.tows, 0.1, 0.3)}-text`, tf(hasKit(truck) ? 'raidUi.stuckRaidKit' : 'raidUi.stuckRaidBare', vars))
}

/** An expected count as the chance it happens at least once, in whole per cent (1 − e^(−count), at most 99). */
function chanceOf(count: number): string {
  const pct = Math.min(99, Math.round((1 - Math.exp(-count)) * 100))
  // A real chance never reads as 0%.
  return num(count > 0.001 ? Math.max(1, pct) : pct)
}

/** One line about the ice creaking but holding. */
function iceNoteText(n: IceNote): string {
  return tf('raidUi.iceCreak', { km: num(n.at / 1000, 1), pct: num(n.use * 100) })
}

/** The weather's name: "Thaw", or "thaw" in the middle of a sentence. */
function weatherName(kind: WeatherId, lower = false): string {
  const name = t(`weather.${kind}` as StringKey)
  return lower ? name.toLowerCase() : name
}

/** What the weather does when it turns, in a few words. */
function weatherTurn(kind: WeatherId): string {
  return t(`weather.${kind}Turn` as StringKey)
}

/** The forecast's words: "Thaw likely (60% chance), coming in somewhere between km 40 and km 60." */
function forecastText(w: StageWeather): string {
  return tf('raidUi.forecast', {
    kind: weatherName(w.kind), word: t(`forecast.${forecastWord(w.chance)}` as StringKey), pct: num(w.chance * 100),
    from: num(w.from / 1000), to: num(w.to / 1000),
  })
}

/** The ice band in the trace rule's colours: quiet is normal, creaking is warm, cracking is over the limit. */
const ICE_CLASS = { quiet: 'cool-text', creaking: 'warm-text', cracks: 'hot-text' } as const

function reducedMotion(): boolean {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

function button(text: string, cls = 'btn'): HTMLButtonElement {
  const b = el('button', cls, text)
  b.type = 'button'
  return b
}

/** A row of buttons where one is picked (aria-pressed). */
function picker<T extends string>(ids: readonly T[], label: (id: T) => string, current: () => T, pick: (id: T) => void): HTMLElement {
  const row = el('div', 'btn-row')
  const buttons = ids.map((id) => {
    const b = button(label(id))
    b.addEventListener('click', () => {
      pick(id)
      sync()
    })
    row.append(b)
    return { id, b }
  })
  const sync = () => {
    for (const { id, b } of buttons) b.setAttribute('aria-pressed', String(id === current()))
  }
  sync()
  return row
}

/** What the raid needs from the garage: the saved raid, and who to tell when it moves on. */
export interface RaidSaves {
  raid: RaidState | null
  onRaid(raid: RaidState | null): void
}

/**
 * The career's side of the raid panel (plan PR 9b). While a career is on,
 * raids start from the career panel (`start`), and when one ends (or you
 * retire) the career is told so it can pay out.
 */
export interface RaidCareer {
  on(): boolean
  /** The raid under way is the career's own entry, not one left over from free play. */
  entered(): boolean
  /** A sponsor has paid towards the raid under way (and takes it back if you retire before finishing a stage). */
  sponsored(): boolean
  /** The raid is over: `retired` if you pulled out. */
  finish(state: RaidState, retired: boolean): void
  /** The raid panel hands over its way to start a career raid. */
  register(start: (state: RaidState) => void): void
}

export function raidPanel(store: BuildStore, saves?: RaidSaves, career?: RaidCareer): HTMLElement {
  const box = el('section', 'panel raid')
  box.id = 'raid'
  box.append(el('h2', '', t('raidUi.title')), el('p', 'lead', t('raidUi.lead')))
  // A raid begun in free play carries on when a career starts, but the career doesn't count it.
  const freeNote = el('p', 'small warm-text', t('raidUi.freeNote'))
  const drawFreeNote = () => {
    freeNote.hidden = !state || !career?.on() || career.entered()
  }
  const body = el('div', 'raid-body')
  box.append(freeNote, body)

  let raidId: RaidId = 'summerSprint'
  let driver: DriverId = 'veteran'
  let state: RaidState | null = null
  /** The stage being driven and its highlight, if any. */
  let run: StageRun | null = null
  let timer = 0
  let raf = 0
  /** What to do if the 3D can't start: the stage on screen sets this, to go back to the page. */
  let onViewFail: () => void = () => {}
  const view3d = raidView(() => onViewFail())
  const radio = getRadio()
  // Only for the moments: a break, and the finish.
  const sound = makeSound()
  /** Stops the last stage's captions listener. */
  let unCaption: () => void = () => {}
  /** Hand the garage a copy, so a stage driven after this can't change what's saved. */
  const saveRaid = () => saves?.onRaid(state ? structuredClone(state) : null)

  function stopTimers(): void {
    window.clearTimeout(timer)
    cancelAnimationFrame(raf)
    view3d.stop()
  }

  function show(...nodes: Node[]): void {
    body.replaceChildren(...nodes)
    // Every screen goes through here, so this is where the rest of the page hears whether a raid is on.
    setRaidUnderWay(state !== null && state.phase !== 'done')
    drawFreeNote()
  }

  /** True while putting a saved raid back on screen at page load: no focus jump or scroll then. */
  let restoring = false

  function focusHead(node: HTMLElement): void {
    if (restoring) return
    node.tabIndex = -1
    node.focus({ preventScroll: true })
    // Next frame, once a held full page has been let go (as in shop.ts).
    requestAnimationFrame(() => box.scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth', block: 'start' }))
  }

  // ── 1. Entry ──

  function entryScreen(): void {
    stopTimers()
    const hadRaid = state !== null
    state = null
    if (hadRaid) saveRaid()
    run = null
    if (career?.on()) {
      // In the career, raids start from the garage above (contracts and your own entries).
      show(el('p', 'small', t('raidUi.careerNote')))
      return
    }
    const raidText = el('p', 'small')
    const rockBox = el('div')
    // What the raid asks for, ticked against the truck on the build screen (Kelbo's playtest, 1 December 2026).
    const needsBox = el('div')
    const driverText = el('p', 'small')
    const syncText = () => {
      const raid = RAIDS[raidId]
      raidText.textContent = `${t(raid.text)} ${tf('raidUi.stagesLine', { n: String(raid.stages.length), km: num(raid.stages.reduce((s, st) => s + stageKm(st), 0)) })}${marathonWords(raid)}`
      const needs = raidNeedsCard(raid, store.cls(), store.build(), store.year())
      needsBox.replaceChildren(...(needs ? [needs] : []))
      rockBox.replaceChildren(raidRockLine(store.truck(), raid), raidStuckLine(store.truck(), raid))
      driverText.textContent = tf('driver.about', { trade: t(DRIVERS[driver].name), text: t(DRIVERS[driver].text) })
    }
    const raidRow = picker(FREE_RAID_IDS, (id) => t(RAIDS[id].name), () => raidId, (id) => {
      raidId = id
      syncText()
    })
    // Free play has no career, so it's the first of each trade's pool (`driverName`).
    const driverRow = picker(DRIVER_IDS, (id) => t(driverName(null, id)), () => driver, (id) => {
      driver = id
      syncText()
    })
    syncText()

    const truck = store.truck()
    const cls = CLASSES.find((c) => c.id === store.cls())!
    const truckLines = el('div')
    truckLines.append(
      el('p', 'small', tf('raidUi.truckLine', { cls: t(cls.name).toLowerCase() })),
      // Every truck carries the same spares (the Spares slot came off the build screen, 1 December 2026).
      el('p', 'small', tf('raidUi.sparesLine', { list: sparesList({ ...SPARES_CARRIED }) })),
    )
    const problems = checkBuild(truck.build, store.rules())
    const enter = button(t('raidUi.enter'), 'btn start-btn')
    if (problems.length) {
      enter.disabled = true
      const what = problems.map((p) => p.kind === 'tooHeavy' ? t('build.tooHeavy') : p.kind === 'tooLight' ? t('build.tooLight') : p.kind === 'overBudget' ? t('build.overBudget') : t('raidUi.partNotYet')).join(', ').toLowerCase()
      truckLines.append(el('p', 'small hot-text', tf('raidUi.cantEnter', { what })))
    }
    enter.addEventListener('click', () => {
      state = enterRaid(raidId, store.build(), driver)
      morningScreen()
    })
    show(
      el('h3', 'raid-sub', t('raidUi.pickRaid')), raidRow, raidText, needsBox, rockBox,
      el('h3', 'raid-sub', t('raidUi.pickDriver')), driverRow, driverText,
      truckLines, enter,
    )
  }

  // ── 2. Morning ──

  function retireButton(): HTMLButtonElement {
    const b = button(t('raidUi.retire'), 'btn small-btn retire-btn')
    let armed = false
    let disarm = 0
    b.addEventListener('click', () => {
      if (armed) {
        window.clearTimeout(disarm)
        if (career?.on() && state) career.finish(state, true)
        entryScreen()
        return
      }
      armed = true
      b.textContent = t(career?.sponsored() && !state?.results.length ? 'raidUi.retireSureSponsor' : 'raidUi.retireSure')
      holdTaps(b)
      disarm = window.setTimeout(() => {
        armed = false
        b.textContent = t('raidUi.retire')
      }, 3000)
    })
    return b
  }

  function conditionList(s: RaidState): HTMLElement {
    const list = el('ul', 'raid-list')
    const worn: { part: Job['part']; index: number; damage: number }[] = []
    for (const part of ['tire', 'bottoming', 'axle', 'mount'] as const) s.wear[part].forEach((f, index) => worn.push({ part, index, damage: f.damage }))
    s.wear.frame.forEach((f, index) => worn.push({ part: 'frame', index, damage: f.damage }))
    const shown = worn.filter((w) => w.damage >= RAID.jobFrom).sort((a, b) => b.damage - a.damage)
    // Bivouac breakdowns: tired oil, cracked bushings and sagged springs, per axle, with what each does.
    const tired: { part: CondPart; index: number; value: number }[] = []
    for (const part of COND_PARTS) s.cond[part].forEach((value, index) => tired.push({ part, index, value }))
    const tiredShown = tired.filter((c) => c.value >= RAID.jobFrom).sort((a, b) => b.value - a.value)
    // Underside hits: dents in the oil pan, diff and fuel tank, and what their leaks cost.
    const dents = UNDER_PARTS.filter((part) => s.under[part] >= RAID.jobFrom)
    if (!shown.length && !tiredShown.length && !dents.length) list.append(el('li', 'small', t('raidUi.allGood')))
    for (const w of shown) {
      const li = el('li', `${bandOf(w.damage, 0.5, 0.85)}-text`, tf('raidUi.wornLine', { part: partName(w.part, w.index), pct: num(w.damage * 100) }))
      list.append(li)
    }
    for (const c of tiredShown) {
      const li = el('li', `${bandOf(c.value, 0.5, 0.85)}-text`, tf('raidUi.tiredLine', {
        part: partName(c.part, c.index), pct: num(c.value * 100), state: t(`raidUi.state.${c.part}` as StringKey),
      }))
      li.append(el('span', 'small cond-effect', effectText(c.part, c.value)))
      list.append(li)
    }
    for (const part of dents) {
      const v = s.under[part]
      const li = el('li', `${bandOf(v, 0.5, 0.85)}-text`, tf('raidUi.dentLine', { part: partName(part, 0), pct: num(v * 100) }))
      const one = { sump: 0, diff: 0, tank: 0, [part]: v }
      li.append(el('span', 'small cond-effect', tf('raidUi.dentEffect', { lost: lostTime(leakPerKm(one) * 100) })))
      list.append(li)
    }
    return list
  }

  /** Draw the waiting morning again for the truck as it's tuned now, keeping the pace call (set by the morning on screen). */
  let redoMorning = (): void => {}
  /** The truck changed since the morning on screen was worked out: it's done again once the player is back to read it. */
  let morningStale = false

  function morningScreen(pace: PaceId = 'steady'): void {
    stopTimers()
    saveRaid()
    morningStale = false
    redoMorning = () => {
      const was = restoring
      restoring = true
      morningScreen(pace)
      restoring = was
    }
    const s = state!
    const raid = raidOf(s)
    const spec = raid.stages[s.stage]!
    const truck = raidTruck(s, store.build())
    const cls = truck.build.cls
    const head = el('h3', 'raid-day', `${tf('raidUi.day', { n: String(s.stage + 1), total: String(raid.stages.length) })} · ${t(spec.tag)}`)
    const par = parTime(cls, spec.segments.map((x) => ({ ground: x.ground, length: x.km * 1000 })))
    const facts = el('p', 'readout-line', tf('raidUi.stageFacts', { km: num(stageKm(spec)), air: num(spec.airC), par: clock(par) }))
    // Fuel (weight and balance): how far the tank goes, and the stops that costs today. Set in Tune's Load section.
    const fuel = truck.load.fuel
    const stops = fuelStops(cls, fuel, stageKm(spec) * 1000)
    const fuelLine = el('p', stops > 0 ? 'small warm-text' : 'small', tf(stops === 0 ? 'raidUi.fuelNone' : stops === 1 ? 'raidUi.fuelOne' : 'raidUi.fuelMany', {
      fuel: fuelWords(fuel).toLowerCase(), km: num(fuelRangeKm(cls, fuel)), n: String(stops), min: num(FUEL_STOP / 60),
    }))
    // Underside hits: how many rocks today's stage should get past the guards, on the truck as it stands (sagged springs sit lower).
    const rocks = el('p', 'small')
    const standing = wornTruck(truck, s.cond)
    const through = stageOutlook(standing, spec.segments, 'steady')
    const guards = guardWords(standing)
    if (through >= 0.05) {
      rocks.className = `small ${bandOf(through, 0.5, 1.5)}-text`
      const n = num(through, 1)
      rocks.textContent = guards ? tf('raidUi.underOutlook', { n, guards }) : tf('raidUi.underOutlookBare', { n })
    } else rocks.hidden = true
    // Getting stuck (recovery kit): how likely today at Steady, and whether the kit (or the shovel) would get it out.
    const stuck = el('p', 'small')
    const day = stuckOutlook(standing, spec.segments, 'steady')
    const wet = raidWeather(s)
    const softens = wet && (wet.kind === 'thaw' || wet.kind === 'whiteout')
    if (day.stuck >= 0.03 || softens) {
      stuck.className = `small ${bandOf(day.tows, 0.03, 0.1)}-text`
      stuck.textContent = tf(hasKit(standing) ? 'raidUi.stuckDayKit' : 'raidUi.stuckDayBare', { pct: chanceOf(day.stuck), tows: chanceOf(day.tows) })
      if (softens) stuck.textContent += ` ${tf('raidUi.stuckWeather', { kind: weatherName(wet!.kind, true) })}`
    } else stuck.hidden = true

    // The roadbook: each piece of ground with its distance, and the checkpoints.
    const total = stageKm(spec)
    const cps = RAID.checkpoints.map((share) => Math.round(total * share))
    const book = el('ol', 'rb-rows raid-book')
    let km = 0
    let cp = 0
    const row = (at: number, text: string, cls2 = '') => {
      const li = el('li', `rb-row ${cls2}`)
      const dist = el('div', 'rb-km')
      dist.append(el('span', 'rb-num', num(at)), el('span', 'rb-unit', t('roadbook.km')))
      li.append(dist, el('p', 'rb-note', text))
      book.append(li)
    }
    // The weather's window, if there's a forecast, as a pencil note in the roadbook.
    const forecast = raidWeather(s)
    let noted = !forecast
    const note = () => {
      noted = true
      row(Math.round(forecast!.from / 1000), tf('raidUi.bookWeather', {
        kind: weatherName(forecast!.kind, true), word: t(`forecast.${forecastWord(forecast!.chance)}` as StringKey), to: num(forecast!.to / 1000),
      }), 'warm-text')
    }
    // Where it gets dark, if it does: a pencil note too.
    const darkKm = (() => { const d = darkFrom(spec); return d === null ? null : d / 1000 })()
    let darkNoted = darkKm === null
    /** The checkpoints, the forecast note and nightfall that come before km `k`, in order. */
    const marksBefore = (k: number) => {
      for (;;) {
        const cpAt = cp < cps.length && (cps[cp] as number) <= k ? (cps[cp] as number) : Infinity
        const noteAt = !noted && forecast!.from / 1000 < k ? forecast!.from / 1000 : Infinity
        const darkAt = !darkNoted && (darkKm as number) < k ? (darkKm as number) : Infinity
        if (cpAt === Infinity && noteAt === Infinity && darkAt === Infinity) return
        if (darkAt <= noteAt && darkAt <= cpAt) {
          darkNoted = true
          row(Math.round(darkAt), t('raidUi.bookDark'), 'warm-text')
        } else if (noteAt < cpAt) note()
        else {
          row(cpAt, tf('raidUi.checkpoint', { n: String(cp + 1) }), 'rb-cp')
          cp++
        }
      }
    }
    for (const seg of spec.segments) {
      // Nightfall right at the start of a piece goes before it.
      marksBefore(km + (darkKm === km ? 1e-6 : 0))
      row(km, tf('raidUi.segment', { ground: t(`ground.${seg.ground}` as StringKey), km: num(seg.km) }))
      km += seg.km
    }
    marksBefore(total)
    const alone = marathonTonight(s)
    row(total, t(alone ? 'raidUi.marathonFinish' : 'raidUi.finish'), 'rb-cp')
    // Marathon stages: tonight there's no crew, or last night there wasn't.
    const marathonNote = el('p', alone ? 'small warm-text' : 'small')
    if (alone) marathonNote.textContent = t('raidUi.marathonToday')
    else if (marathonLastNight(s)) marathonNote.textContent = t('raidUi.marathonDayTwo')
    else marathonNote.hidden = true

    // How the driver slept last night.
    const mood = restMood(s.rest ?? 1)
    const sleptLine = el('p', `small ${mood === 'tired' ? 'warm' : 'cool'}-text`)
    if (mood === 'fair') sleptLine.hidden = true
    else sleptLine.textContent = tf(mood === 'tired' ? 'night.morningTired' : 'night.morningRested', { min: restTime(s, s.rest ?? 1) })

    // Lake ice: how it reads for this truck at each pace call.
    const iceBox = el('div')
    if (spec.ice) {
      const list = el('ul', 'raid-list')
      for (const p of PACES) {
        const r = iceAtPace(spec, truck, s.entry.driver, p)!
        list.append(el('li', ICE_CLASS[r.band], tf('raidUi.iceLine', { pace: t(`pace.${p}` as StringKey), pct: num(r.use * 100), word: t(`raidUi.ice.${r.band}` as StringKey) })))
      }
      iceBox.append(
        el('h4', 'raid-sub', t('raidUi.iceHead')),
        el('p', 'small', tf('raidUi.iceFacts', { cm: num(spec.ice.cm), t: num(truck.mass / 1000, 1) })),
        list,
        el('p', 'small', t('raidUi.iceNote')),
      )
    }

    // The weather: the forecast for the day, and what it would do.
    const weather = forecast
    const weatherBox = el('div')
    weatherBox.append(el('h4', 'raid-sub', t('raidUi.weatherHead')))
    if (!weather) weatherBox.append(el('p', 'small', t('raidUi.clearDay')))
    else {
      weatherBox.append(
        el('p', 'readout-line', forecastText(weather)),
        el('p', 'small', t(`weather.${weather.kind}Text` as StringKey)),
        el('p', 'small', t('raidUi.forecastNote')),
      )
    }

    // After dark: how far the lamps reach, what that does to the speed, and how many ruts they should show.
    // Every truck has the same lamps, so the pace call is the one thing to change here.
    const nightBox = el('div')
    const outlook = nightOutlook(spec, wornTruck(truck, s.cond), s.entry.driver, 'steady')
    if (outlook) {
      const beam = truck.beam
      const darkKmNow = num(outlook.length / 1000)
      const unseen = outlook.ruts > 0 ? 1 - outlook.seen / outlook.ruts : 0
      const band: Band = unseen <= 0.3 ? 'cool' : unseen <= 0.55 ? 'warm' : 'hot'
      const slowed = outlook.slowed.map((x) => tf('raidUi.nightSlowItem', {
        ground: t(`ground.${x.ground}` as StringKey), night: num(x.night * 3.6), day: num(x.day * 3.6),
      }))
      const ruts = el('p', 'readout-line')
      ruts.append(
        tf('raidUi.nightRuts', { ruts: num(outlook.ruts), seen: num(outlook.seen) }), ' ',
        el('span', `chip ${band}`, BAND_WORD[band]),
      )
      nightBox.append(
        el('h4', 'raid-sub', t('raidUi.nightHead')),
        el('p', 'readout-line', outlook.dark <= 0 ? tf('raidUi.nightAll', { dark: darkKmNow }) : tf('raidUi.nightFrom', { km: num(outlook.dark / 1000), dark: darkKmNow })),
        el('p', 'readout-line', tf('raidUi.nightLamps', { reach: num(beam.reach), spread: num(beam.spread * 100) })),
        el('p', 'small', slowed.length
          ? tf('raidUi.nightSlowed', { list: slowed.join(', '), pace: t('pace.steady').toLowerCase(), lost: lostTime(outlook.lost) })
          : tf('raidUi.nightFast', { pace: t('pace.steady').toLowerCase() })),
        ruts,
        el('p', 'small', t('raidUi.nightNote')),
      )
    }

    // The pace check (playtest, 26 November 2026): what each pace call does to this truck on today's rough ground.
    const checkBox = paceCheckBlock(wornTruck(truck, s.cond), s.entry.driver, groundsToCheck(spec.segments.map((x) => x.ground)), spec.airC, 'paceCheck.leadRaid')

    const settings = el('p', 'small', store.cls() === s.entry.build.cls ? t('raidUi.settingsNote') : t('raidUi.otherClass'))
    const paceText = el('p', 'small')
    const syncPace = () => (paceText.textContent = t(`raidUi.pace.${pace}` as StringKey))
    const paceRow = picker(PACES, (id) => t(`pace.${id}` as StringKey), () => pace, (id) => {
      pace = id
      syncPace()
    })
    syncPace()
    // Get the co-driver's voice ready while the player reads the roadbook.
    radio.prepare()
    const start = button(t('raidUi.start'), 'btn start-btn')
    start.addEventListener('click', () => {
      run = startStage(s, raidTruck(s, store.build()), pace)
      run.asks = true
      stageScreen()
    })
    // The pace call and Start ride pinned above the tabs while the morning's long page scrolls
    // (playtest of 1 Dec 2026, finding 52: Start sat 2,000 to 3,000 px down, every day).
    const startBar = el('div', 'start-bar')
    startBar.append(paceRow, start)
    // Grudges (career): the drivers in the field out to get you, door rubs earlier in this raid included.
    const angry = s.entry.field ? raidGrudges(s, s.entry.field).filter((r) => r.driver && grudgeLevel(r.grudge ?? 0) > 0) : []
    const grudgeLine = el('p', 'small warm-text')
    if (angry.length) {
      grudgeLine.textContent = tf('raidUi.grudgeField', {
        list: angry.map((r) => tf('raidUi.grudgeName', { driver: t(r.driver!), level: t(`grudge.level.${grudgeLevel(r.grudge ?? 0)}` as StringKey) })).join(', '),
      })
    } else grudgeLine.hidden = true
    show(
      head, facts, sleptLine, marathonNote, fuelLine, rocks, stuck, grudgeLine,
      el('h4', 'raid-sub', t('raidUi.roadbook')), book, weatherBox, nightBox, iceBox,
      el('h4', 'raid-sub', t('raidUi.condition')), conditionList(s),
      el('p', 'small', tf('raidUi.sparesLine', { list: sparesList(s.spares) })), settings,
      checkBox, el('h4', 'raid-sub', t('raidUi.paceCall')), paceText, startBar, retireButton(),
    )
    focusHead(head)
  }

  // ── 3. The stage ──

  function stageScreen(): void {
    stopTimers()
    const s = state!
    const r = run!
    // Every way in here is a tap, which is when browsers let sound start.
    radio.hush()
    radio.wake()
    sound.wake()
    const raid = raidOf(s)
    const totalM = stageKm(r.spec) * 1000
    const head = el('h3', 'raid-day', `${tf('raidUi.day', { n: String(r.stage + 1), total: String(raid.stages.length) })} · ${t(r.spec.tag)}`)
    const liveHead = el('p', 'live-head')
    liveHead.setAttribute('aria-live', 'off')
    const progress = el('div', 'live-progress')
    const fill = el('div', 'live-fill')
    progress.append(fill)
    // Full page or in the page with the trace: one button swaps between them, the same pick as the test track's.
    let full = readFullPage()
    const sizeBtn = button('', 'btn chip-btn size-btn')
    const stage = el('div', 'live raid-live')
    const layout = () => {
      const on = full && view3d.works()
      stage.classList.toggle('full', on)
      sizeBtn.hidden = !view3d.works()
      sizeBtn.textContent = t(on ? 'shop.traces' : 'shop.fullPage')
    }
    sizeBtn.addEventListener('click', () => {
      full = !full
      writeFullPage(full)
      layout()
      if (!full) stage.scrollIntoView({ behavior: 'auto', block: 'start' })
    })
    onViewFail = layout
    // Full page there's no chart, so the two things it traces sit over the picture: the hottest oil and the most worn part.
    const gauge = (label: string) => {
      const cell = el('div', 'corner')
      const value = el('span', 'corner-oil')
      const chip = el('span', 'chip cool')
      cell.append(el('span', 'corner-name', label), value, chip)
      return { cell, value, chip }
    }
    const oilGauge = gauge(t('raidUi.gaugeOil'))
    const wearGauge = gauge(t('raidUi.gaugeWear'))
    const gauges = el('div', 'corners raid-gauges')
    gauges.append(oilGauge.cell, wearGauge.cell)
    let channel: 'oil' | 'wear' = 'oil'
    const chTitle = el('h4', 'sim-chart-title')
    const chartHolder = el('div', 'sim-chart')
    const readout = el('p', 'readout-line')
    const channelRow = picker(['oil', 'wear'] as const, (c) => t(c === 'oil' ? 'live.oil' : 'live.wear'), () => channel, (c) => {
      channel = c
      chart = null
      draw(shownTo)
    })
    const log = el('ul', 'raid-log')
    log.setAttribute('aria-live', 'polite')
    // The co-driver's words, over the picture while he talks.
    const caption = el('p', 'radio-caption')
    const captionText = el('span')
    caption.append(el('span', 'radio-who', t('radio.who')), ' ', captionText)
    caption.hidden = true
    unCaption()
    unCaption = radio.onCaption((text) => {
      caption.hidden = text === null
      captionText.textContent = text ?? ''
    })
    const lower = el('div', 'raid-lower')
    lower.append(caption, log)
    /** The ground the co-driver last called, so a long stretch of it isn't called every clip. */
    let calledGround: GroundId | null = null
    /** Warned about warm shocks yet this stage. */
    let calledHot = false
    /** True while the page catches up after a skip: no calls for what flew past. */
    let quiet = false
    const call = (lines: RadioLine[], urgent = false) => {
      if (!quiet) radio.say(lines, urgent)
    }
    const skip = button(t('raidUi.skip'))
    const card = el('div', 'raid-card')
    const ride = r.truck.ride
    const warm = Math.min(ride.front.damper.warmFrom, ride.rear.damper.warmFrom) - C0
    const red = Math.min(ride.front.damper.redLine, ride.rear.damper.redLine) - C0

    let chart: LineChart | null = null
    let chartLen = -1
    let shownTo = 0
    let logged = 0
    let creaks = 0
    let turned = false
    let nightfall = false
    /** Rivals met on the road so far this stage (rivals on stage), and how many are in the log. */
    const meets: Encounter[] = []
    let metLogged = 0

    /** Draw the trace up to `upTo` metres (rebuilt when the sim adds to it). */
    function draw(upTo: number): void {
      shownTo = upTo
      const tr = r.trace
      if (!chart || chartLen !== tr.distance.length) {
        chartLen = tr.distance.length
        const xs = tr.distance.map((d) => d / 1000)
        const ys = channel === 'oil' ? tr.oil.map((k) => k - C0) : tr.wear.map((w) => w * 100)
        // Ticks at the start and the two checkpoints; the finish is the right-hand edge.
        const ticks = [0, ...RAID.checkpoints.map((c) => Math.round((totalM * c) / 1000))]
        chTitle.textContent = t(channel === 'oil' ? 'raidUi.chOil' : 'raidUi.chWear')
        chart = lineChart({
          series: { x: xs, y: ys },
          warm: channel === 'oil' ? warm : 50,
          limit: channel === 'oil' ? red : 100,
          xMin: 0,
          xMax: totalM / 1000,
          xTicks: ticks.map((x) => ({ x, label: num(x) })),
          xLabel: t('raidUi.axis'),
          yInclude: channel === 'oil' ? [r.airTemp - C0, warm] : [0, 50],
          alt: t('raidUi.view'),
        })
        chartHolder.replaceChildren(chart.svg)
      }
      const at = chart.reveal(upTo / 1000)
      const value = `${num(at.value)}${channel === 'oil' ? ' °C' : '%'} · ${BAND_WORD[at.band]}`
      readout.textContent = value
      chart.svg.setAttribute('aria-label', tf('raidUi.alt', { channel: t(channel === 'oil' ? 'raidUi.chOil' : 'raidUi.chWear').toLowerCase(), value }))
      fill.style.width = `${Math.min(100, (upTo / totalM) * 100)}%`
      // The two gauges read the same trace at the same place.
      let n = 0
      while (n < tr.distance.length && (tr.distance[n] as number) <= upTo) n++
      n = Math.max(1, n)
      const oilNow = (tr.oil[n - 1] as number) - C0
      const wearNow = (tr.wear[n - 1] as number) * 100
      const set = (g: typeof oilGauge, text: string, band: Band) => {
        g.value.textContent = text
        g.chip.className = `chip ${band}`
        g.chip.textContent = BAND_WORD[band]
        g.cell.dataset.band = band
      }
      set(oilGauge, `${num(oilNow)} °C`, bandOf(oilNow, warm, red))
      if (!calledHot && bandOf(oilNow, warm, red) !== 'cool') {
        calledHot = true
        call(['hot'])
      }
      set(wearGauge, `${num(wearNow)}%`, bandOf(wearNow, 50, 100))
      // Everything that happened up to here goes into the log in the order it happened along the road:
      // stops, the ice creaking, rivals met, nightfall and the weather turning. When the picture jumps ahead
      // (Skip), they used to go in kind by kind, so a door rub could land after a pass it came before
      // (playtest of 1 Dec 2026, finding 54).
      const due: { at: number; add: () => void }[] = []
      while (logged < r.stops.length && (r.stops[logged] as Stop).at <= upTo + 1) {
        const st = r.stops[logged++] as Stop
        due.push({ at: st.at, add: () => addStop(st) })
      }
      while (creaks < r.iceNotes.length && (r.iceNotes[creaks] as IceNote).at <= upTo + 1) {
        const note = r.iceNotes[creaks++] as IceNote
        due.push({ at: note.at, add: () => {
          log.append(el('li', 'warm-text', iceNoteText(note)))
          call(['creak'])
        } })
      }
      // Rivals met on the road, as the highlight passes the place.
      while (metLogged < meets.length && (meets[metLogged] as Encounter).at <= upTo + 1) {
        const e = meets[metLogged++] as Encounter
        due.push({ at: e.at, add: () => log.append(el('li', e.kind === 'rub' ? 'warm-text' : '', meetText(e, s.entry.field))) })
      }
      // Nightfall, as the highlight passes the place.
      if (!nightfall && r.dark !== null && r.dark <= upTo + 1 && r.dark > 0) {
        nightfall = true
        const dark = r.dark
        due.push({ at: dark, add: () => log.append(el('li', 'warm-text', tf('raidUi.darkFalls', { km: num(dark / 1000, 1) }))) })
      }
      // The weather turning, as the highlight passes the place.
      const w = r.weather
      if (!turned && w && weatherOn(w, r.at) && w.at <= upTo + 1) {
        turned = true
        due.push({ at: w.at, add: () => {
          log.append(el('li', 'warm-text', tf('raidUi.weatherTurn', { km: num(w.at / 1000, 1), kind: weatherName(w.kind), what: weatherTurn(w.kind) })))
          call([w.kind])
        } })
      }
      // A stable sort: things at the same place keep the order above.
      due.sort((a, b) => a.at - b.at)
      for (const d of due) d.add()
    }

    function addStop(st: Stop): void {
      log.append(el('li', 'hot-text', stopText(st)))
      // Trouble cuts in over whatever he was saying.
      const line: RadioLine = st.fix === 'cool' ? 'cool' : st.kind === 'ice' ? 'crack' : st.kind === 'slide' ? 'slide' : st.fix === 'patch' ? 'under' : 'stop'
      call([line], true)
    }

    function headline(km: number, ground: string, pace: PaceId): void {
      liveHead.textContent = tf('raidUi.liveHead', {
        leg: String(r.leg + 1), km: num(km / 1000), total: num(totalM / 1000), ground, pace: t(`pace.${pace}` as StringKey),
      })
    }

    /** Drive on in the sim, a piece of ground per tick so the page keeps drawing: to the next checkpoint, or the co-driver's next question. */
    function driveLeg(): void {
      card.replaceChildren()
      stage.classList.remove('at-checkpoint')
      skip.hidden = true
      const legStart = r.at
      const clipsBefore = r.clips.length
      liveHead.textContent = tf('raidUi.driving', { n: String(r.leg + 1) })
      call([legStart === 0 ? 'go' : 'goOn'])
      const step = () => {
        advanceStage(s, r)
        if (r.status === 'driving') {
          timer = window.setTimeout(step, 0)
          return
        }
        void playLeg(legStart, clipsBefore)
      }
      timer = window.setTimeout(step, 30)
    }

    /** Play the highlight of the road since `legStart` (its clips start at `clipsBefore`), then the question, the checkpoint or the finish. */
    async function playLeg(legStart: number, clipsBefore: number): Promise<void> {
      const leg = r.leg
      const legEnd = r.at
      // Rivals met on the road in this leg: each plays in the clip nearest to where it happened.
      const legMeets = stageEncounters(s, r).filter((e) => e.leg === leg && !meets.some((m) => m.id === e.id && m.kind === e.kind))
      meets.push(...legMeets)
      const clips: Clip[] = legHighlights(r.clips.slice(clipsBefore), leg, clipsFor((legEnd - legStart) / (r.legs[leg]!.to - r.legs[leg]!.from)), legMeets.map((e) => e.at))
      const meetOf = new Map<number, Encounter>()
      for (const e of legMeets) {
        let best = -1
        clips.forEach((c, k) => {
          if (c.broken || meetOf.has(k)) return
          if (best < 0 || Math.abs(c.at - e.at) < Math.abs((clips[best] as Clip).at - e.at)) best = k
        })
        if (best >= 0) meetOf.set(best, e)
      }
      skip.textContent = t(r.status === 'finished' ? 'raidUi.skipFinish' : r.status === 'asking' ? 'raidUi.skipAsk' : 'raidUi.skip')
      skip.hidden = false
      // A tap on Skip while the 3D view loads and the co-driver counts down used to do nothing (playtest of
      // 1 Dec 2026, finding 55): it's remembered now, and the leg skips as soon as it's ready.
      let skipAsked = false
      skip.onclick = () => {
        skipAsked = true
        radio.hush()
      }
      const cls = r.truck.build.cls
      const paints = new Map(legMeets.map((e) => [e, meetPaint(e, cls, store.year(), s.entry.field)]))
      await view3d.setLeg(r.truck, clips, raidPlace(raidOf(s), r.stage), [...new Set([...paints.values()].map((p) => p.bodyYear))])
      // The truck moves off as the co-driver finishes "Three, two, one… go!" (or "Right. Off we go.").
      await radio.quiet(3500)
      if (run !== r) return
      let i = 0
      let clipStart = 0
      let duration = 0
      const pace = r.paces[leg] as PaceId
      const begin = () => {
        const c = clips[i]
        if (!c) {
          endLeg()
          return
        }
        // A rival met here: the truck in the picture, and what the co-driver says when you come level.
        const meet = meetOf.get(i)
        const rival = meet
          ? {
              show: rivalShowFor(meet, cls, paints.get(meet)!, () => {
                if (run !== r) return
                if (meet.kind === 'rub') call(['doors'], true)
                else if (meet.kind === 'pass') call(['through'])
              }),
              caption: tf(`raidUi.viewMeet.${meet.kind}` as StringKey, { who: entrantName(meet.id, s.entry.field) }),
            }
          : null
        // The truck as muddy, snowy and dented as the raid has made it by this moment.
        view3d.show(i, r.weather && weatherOn(r.weather, c.at) ? r.weather.kind : null, raidGrime(s, r, c.at), darkAt(r.dark, c.at), rival)
        const span = c.poses[c.poses.length - 1]!.t - c.poses[0]!.t
        duration = c.broken ? span / BREAK_RATE + BREAK_HOLD : span
        clipStart = performance.now()
        // The co-driver reads this clip's road ahead of the truck.
        const said = meet ? null : clipCall({ ground: c.ground, road: c.road, from: c.poses[0]!.x, to: c.poses[c.poses.length - 1]!.x }, calledGround)
        if (meet) call([MEET_CALL[meet.kind]])
        else if (said) {
          calledGround = said.ground
          call(said.lines)
        }
        const eased = r.stops.filter((st) => st.leg === leg && st.at <= c.at).length
        const answer = r.calls.find((x) => c.at >= x.at && c.at < x.to)?.answer
        headline(c.at, t(`ground.${c.ground}` as StringKey), easedPace(pace, Math.min(RAID.easeSteps, eased) + (answer ? ANSWER_EASE[answer] : 0)))
      }
      // Which clip's break has had its moment.
      let broke = -1
      const frame = (now: number) => {
        if (run !== r) return
        const c = clips[i]
        if (!c) return
        const span = c.poses[c.poses.length - 1]!.t - c.poses[0]!.t
        const played = Math.min(span, ((now - clipStart) / 1000) * (c.broken ? BREAK_RATE : 1))
        draw(Math.max(shownTo, c.at + played * c.speed))
        // The slow-motion clip reaches the break: the same moment as on the test track.
        if (c.broken && played >= span && broke !== i) {
          broke = i
          sound.broke(c.broken.kind)
          breakMoment(view3d.element, c.broken)
        }
        if ((now - clipStart) / 1000 >= duration) {
          i++
          begin()
        }
        if (clips[i]) raf = requestAnimationFrame(frame)
      }
      const endLeg = () => {
        cancelAnimationFrame(raf)
        // Catching up to the end of the leg: what flew past goes in the log without a call.
        quiet = true
        draw(legEnd)
        quiet = false
        if (r.status === 'checkpoint') call(['checkpoint'])
        else if (r.ask) call(r.ask.kind === 'hot' ? ['hot'] : [], true)
        else if (!r.late) call(['finish'])
        const lastSeg = r.legs[leg]?.segments.at(-1)
        headline(legEnd, lastSeg ? t(`ground.${lastSeg.ground}` as StringKey) : '', currentPace(r))
        if (r.status === 'checkpoint') checkpointCard()
        else if (r.ask) questionCard(r.ask)
        else finishCard()
      }
      const skipNow = () => {
        radio.hush()
        cancelAnimationFrame(raf)
        clips.length = i
        endLeg()
      }
      skip.onclick = skipNow
      if (!clips.length) {
        draw(legStart)
        endLeg()
        return
      }
      if (skipAsked) {
        skipNow()
        return
      }
      begin()
      raf = requestAnimationFrame(frame)
    }

    /** The co-driver wants to know something (radioAsk.ts): the road waits for the answer. */
    function questionCard(ask: RadioAsk): void {
      skip.hidden = true
      card.replaceChildren(...askCard(s, r, ask, (id: CallAnswer) => {
        radio.wake()
        answerCall(s, r, id)
        log.append(el('li', '', callText(r.calls.at(-1)!)))
        driveLeg()
      }))
      showCard()
    }

    /** Bring the card up. Full page, it takes the gauges' room, right under the thumb that tapped Skip. */
    function showCard(): void {
      holdTaps(card)
      stage.classList.add('at-checkpoint')
      card.scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth', block: 'nearest' })
    }

    function checkpointCard(): void {
      skip.hidden = true
      const n = r.leg + 1
      const mine = r.time
      const field = [mine, ...r.rivals.map((x) => x.splits[r.leg] as number)].sort((a, b) => a - b)
      const pos = field.indexOf(mine) + 1
      const oil = Math.max(...r.oil) - C0
      const worst = mostWorn(r.wear)
      const h = el('h4', 'raid-sub', tf('raidUi.atCheckpoint', { n: String(n) }))
      let pace: PaceId = r.paces[r.leg] as PaceId
      const paceText = el('p', 'small')
      const syncPace = () => (paceText.textContent = t(`raidUi.pace.${pace}` as StringKey))
      const row = picker(PACES, (id) => t(`pace.${id}` as StringKey), () => pace, (id) => {
        pace = id
        syncPace()
      })
      syncPace()
      const go = button(t('raidUi.goOn'), 'btn start-btn')
      go.addEventListener('click', () => {
        radio.wake()
        sound.wake()
        leaveCheckpoint(r, pace)
        driveLeg()
      })
      const lost = el('div')
      lost.append(...legTimeLines(r).map((line, i) => el('p', i === 0 ? 'small hot-text' : 'small', line)))
      const notes = el('div')
      if (r.limped && r.stops.filter((st) => st.leg === r.leg).length >= RAID.maxStopsPerLeg) notes.append(el('p', 'small hot-text', t('raidUi.limped')))
      // The weather so far: on since the turn, still to come, or held off.
      const w = r.weather
      if (w && weatherOn(w, r.at)) {
        notes.append(el('p', 'small warm-text', tf('raidUi.cpWeatherOn', { kind: weatherName(w.kind), km: num(w.at / 1000), what: weatherTurn(w.kind) })))
      } else if (w && r.at < w.to) {
        // The forecast firms up as the day goes on (Kelbo's playtest): a new chance, and a narrower window once inside it.
        const f = forecastAt(w, r.at)
        notes.append(el('p', 'small', tf('raidUi.cpWeatherDue', {
          kind: weatherName(w.kind, true), word: t(`forecast.${forecastWord(f.chance)}` as StringKey),
          pct: num(f.chance * 100), was: num(w.chance * 100), from: num(f.from / 1000), to: num(f.to / 1000),
        })))
      } else if (w) {
        notes.append(el('p', 'small', tf('raidUi.cpWeatherHeld', { kind: weatherName(w.kind, true) })))
      }
      card.replaceChildren(
        h,
        el('p', 'readout-line', tf('raidUi.cpTime', { time: clock(mine), place: tf('raidUi.cpPlace', { pos: ordinal(pos), n: String(field.length) }) })),
        lost,
        el('p', 'readout-line', tf('raidUi.cpOil', { oil: num(oil), band: oil < 0 ? t('raidUi.coldOil') : BAND_WORD[bandOf(oil, warm, red)] })),
        el('p', 'readout-line', worst.damage < 0.005 ? t('raidUi.cpWornNone') : tf('raidUi.cpWorn', { part: partName(worst.part, worst.index), wear: num(worst.damage * 100) })),
        notes,
        el('p', 'small', tf('raidUi.nextPace', { n: String(n + 1) })), row, paceText, go,
      )
      showCard()
      go.focus({ preventScroll: true })
    }

    function finishCard(): void {
      skip.hidden = true
      const late = r.late
      const rec = finishStage(s, r)
      run = null
      resultsScreen(rec, late, r.calls)
    }

    view3d.element.hidden = true
    const liveTop = el('div', 'live-top')
    liveTop.append(liveHead, sizeBtn)
    const headBox = el('div', 'live-headbox')
    headBox.append(liveTop, progress)
    const hud = el('div', 'live-hud')
    hud.append(headBox, gauges)
    const traces = el('div', 'traces')
    traces.append(channelRow, chTitle, chartHolder, readout)
    const foot = el('div', 'raid-foot')
    foot.append(skip, card)
    stage.append(view3d.element, hud, traces, lower, foot)
    layout()
    show(head, stage)
    draw(0)
    focusHead(head)
    driveLeg()
  }

  // ── 4. Results ──

  function standingsTable(rows: { who: string; time: number }[], rec: StageRecord | null): HTMLElement {
    const table = raidTable(rows, rec, state?.entry.field, state ? t('raidUi.you') : undefined)
    // The places come in one after another, from the top (style.css, `.raid-table.reveal`).
    table.classList.add('reveal')
    return table
  }

  /**
   * Why each kind of breakage happened, and a jump to the first fix that makes sense for this truck this year,
   * so a stop is never just a time lost (playtest of 1 Dec 2026, finding 44). Pace is left out: it isn't a part.
   */
  function stopWhy(stops: readonly Stop[], b: TruckBuild): HTMLElement[] {
    const out: HTMLElement[] = []
    const seen = new Set<string>()
    for (const st of stops) {
      const info = (FAILURES as Partial<Record<string, (typeof FAILURES)[keyof typeof FAILURES]>>)[st.kind]
      if (!info || seen.has(st.kind)) continue
      seen.add(st.kind)
      out.push(el('p', 'small', tf('raidUi.stopWhy', { what: t(info.name), why: t(info.cause) })))
      const { text, jump } = stopFix(st, b, store.year())
      if (jump) {
        const go = button(t(text), 'btn small-btn')
        go.addEventListener('click', () => jumpTo(jump))
        out.push(go)
      }
    }
    return out
  }

  function resultsScreen(rec: StageRecord, late: boolean, calls: readonly RadioCall[]): void {
    stopTimers()
    saveRaid()
    const s = state!
    const n = s.results.length
    const day = standings(s, n - 1)
    const pos = day.findIndex((x) => x.who === 'you') + 1
    const head = el('h3', 'raid-day', tf('raidUi.stageDone', { n: String(n) }))
    const lines = el('div')
    lines.append(el('p', 'readout-line', tf('raidUi.stageTime', { time: clock(rec.time), pos: ordinal(pos), n: String(day.length) })))
    if (late) lines.append(el('p', 'small hot-text', t(rec.stops.some((st) => st.fix === 'sweep') ? 'raidUi.towedSweep' : 'raidUi.towed')))
    if (!rec.stops.length) lines.append(el('p', 'small', t('raidUi.noStops')))
    else {
      const stops = el('ul', 'raid-log')
      for (const st of rec.stops) stops.append(el('li', 'hot-text', stopText(st)))
      lines.append(stops)
      lines.append(...stopWhy(rec.stops, s.entry.build))
    }
    for (const n of rec.iceNotes ?? []) lines.append(el('p', 'small warm-text', iceNoteText(n)))
    const w = rec.weather
    if (w?.comes) lines.append(el('p', 'small warm-text', tf('raidUi.resWeather', { kind: weatherName(w.kind), km: num(w.at / 1000) })))
    else if (w) lines.append(el('p', 'small', tf('raidUi.cpWeatherHeld', { kind: weatherName(w.kind, true) })))
    for (const c of calls) lines.append(el('p', 'small', callText(c)))
    if (rec.limped) lines.append(el('p', 'small hot-text', t('raidUi.limped')))
    // Grudges (career): trucks caught and rubbed doors with on the way past.
    const bumped = dustBumps(s, n - 1)
    const spray = t(raidOf(s).season === 'winter' ? 'raidUi.spray.snow' : 'raidUi.spray.dust')
    for (const id of bumped) {
      const r = s.entry.field?.find((x) => x.id === id)
      if (r?.driver) lines.append(el('p', 'small warm-text', tf('raidUi.dustBump', { driver: t(r.driver), who: teamAndNumber(r), spray })))
    }
    if (bumped.length && rec.paces.includes('push')) lines.append(el('p', 'small', t('raidUi.dustPush')))
    // Night: what the lamps showed.
    const nt = rec.night
    if (nt) {
      const unseen = Math.round(nt.unseen)
      if (unseen >= 1) lines.append(el('p', 'small warm-text', tf('raidUi.resNight', { seen: num(nt.seen), unseen: num(unseen) })))
      else lines.append(el('p', 'small cool-text', tf('raidUi.resNightClean', { seen: num(nt.seen) })))
    }
    // Underside hits: what the guards took, what the leaks cost, and where to fix it for next time.
    const guards = guardWords(raidTruck(s))
    const took = rec.guardHits ?? 0
    if (guards && took > 0) {
      lines.append(el('p', 'small cool-text', upFirst(took === 1 ? tf('raidUi.guardHit', { guards }) : tf('raidUi.guardHits', { guards, n: String(took) }))))
    }
    if ((rec.leak ?? 0) >= 1) lines.append(el('p', 'small warm-text', tf('raidUi.leakLine', { lost: lostTime(rec.leak ?? 0) })))
    if ((rec.fuelStops ?? 0) > 0) lines.append(el('p', 'small', tf('raidUi.fuelLine', { n: String(rec.fuelStops), lost: lostTime(rec.fuel ?? 0) })))
    if (rec.stops.some((st) => isUnderPart(st.kind))) {
      const jump = button(t('raidUi.toProtection'), 'btn small-btn')
      jump.addEventListener('click', () => jumpTo({ kind: 'slot', slot: 'protection' }))
      lines.append(el('p', 'small', t('raidUi.underHint')), jump)
    }
    // Stuck (recovery kit): a tow by the sweep truck says what would have got it out; a kit that did is a cool line.
    const stuckStops = rec.stops.filter((st) => st.kind === 'bogged' || st.kind === 'hungUp')
    if (stuckStops.length) {
      const swept = stuckStops.some((st) => st.fix === 'sweep')
      const usedKit = stuckStops.some((st) => st.fix === 'boards' || st.fix === 'jack' || st.fix === 'winch')
      // The kit is used whenever it's quicker, so only a stop past the shovel's reach was one the kit alone could save.
      const past = stuckStops.some((st) => (st.kind === 'bogged' || st.kind === 'hungUp') && (st.depth ?? 0) > RECOVERY.reach.shovel[st.kind])
      if (usedKit && !swept) lines.append(el('p', 'small cool-text', t(past ? 'raidUi.kitSaved' : 'raidUi.kitQuicker')))
      if (swept || !usedKit) {
        const jump = button(t('raidUi.toRecovery'), 'btn small-btn')
        jump.addEventListener('click', () => jumpTo({ kind: 'slot', slot: 'recovery' }))
        lines.append(el('p', 'small', t(swept ? 'raidUi.sweptHint' : 'raidUi.stuckHint')), jump)
      }
    }
    const next = button(t(s.phase === 'done' ? 'raidUi.toFinal' : isMarathonNight(s) ? 'raidUi.toMarathon' : 'raidUi.toBivouac'), 'btn start-btn')
    next.addEventListener('click', () => (s.phase === 'done' ? finalScreen() : bivouacScreen()))
    show(
      head, lines,
      el('h4', 'raid-sub', t('raidUi.stageTable')), standingsTable(day, rec),
      el('h4', 'raid-sub', t('raidUi.overallTable')), standingsTable(standings(s), null),
      next,
    )
    focusHead(head)
  }

  // ── 5. The bivouac ──

  function bivouacScreen(): void {
    stopTimers()
    const s = state!
    // The Long One's halfway rest day (plan PR 13): a whole day in the bivouac.
    const rest = isRestDay(s)
    // Marathon stages: no crew tonight, so the driver works alone with what's on board.
    const alone = isMarathonNight(s)
    const head = el('h3', 'raid-day', rest ? t('raidUi.restDay') : alone ? tf('raidUi.marathonNight', { n: String(s.stage) }) : tf('raidUi.bivouac', { n: String(s.stage) }))
    const jobs = bivouacJobs(s)
    const picked = new Set<Job>()
    const hoursLine = el('p', 'readout-line')
    const hoursBar = el('div', 'live-progress')
    const hoursFill = el('div', 'live-fill')
    hoursBar.append(hoursFill)
    const sparesLine = el('p', 'small')
    const moneyLine = el('p', 'small')
    const inCareer = s.entry.budget !== undefined
    // Hours, spares and money stay pinned at the top while scrolling the jobs (style.css .bivouac-counters).
    const counters = el('div', 'bivouac-counters')
    counters.setAttribute('aria-live', 'polite')
    const hoursBox = el('div', 'counter-hours')
    hoursBox.append(hoursLine, hoursBar)
    const stockBox = el('div', 'counter-stock')
    stockBox.append(sparesLine, moneyLine)
    counters.append(hoursBox, stockBox)
    const sleepLine = el('p', 'small')
    hoursBox.append(sleepLine)
    const list = el('ul', 'job-list')
    const rows = jobs.map((job) => {
      const li = el('li')
      const b = button('', 'fix-btn job-btn')
      const what = el('span', 'fix-what', `${t(JOBS[job.kind].name)}: ${partName(job.part, job.index)}`)
      const meta = el('span', 'fix-where')
      b.append(what, meta)
      b.addEventListener('click', () => {
        if (picked.has(job)) picked.delete(job)
        else {
          for (const other of picked) if (other.part === job.part && other.index === job.index) picked.delete(other)
          picked.add(job)
        }
        sync()
      })
      li.append(b)
      list.append(li)
      return { job, b, meta }
    })
    function sync(): void {
      const chosen = [...picked]
      const used = jobHours(chosen)
      const have = bivouacHours(s)
      const over = used > have + 1e-9
      hoursLine.textContent = tf(over ? 'night.over' : 'raidUi.hoursUsed', { used: hoursText(used), total: num(have), over: hoursText(used - have) })
      hoursFill.style.width = `${Math.min(100, (used / have) * 100)}%`
      hoursFill.classList.toggle('over', over)
      const rest = restAfter(used, have)
      const mood = restMood(rest)
      sleepLine.replaceChildren(el('span', `chip ${mood === 'rested' ? 'cool' : mood === 'tired' ? 'warm' : ''}`, t(`night.${mood}`)), ` ${tf(`night.${mood}Text`, { min: restTime(s, rest) })}`)
      const left = nightSpares(s)
      for (const j of chosen) if (j.spare) left[j.spare]--
      sparesLine.textContent = tf('raidUi.sparesLine', { list: sparesList(left) })
      const cashLeft = partsMoney(s) - chosen.reduce((sum, j) => sum + j.cost, 0)
      moneyLine.textContent = alone
        ? t('raidUi.marathonMoney')
        : inCareer
        ? tf('raidUi.moneyCareer', { left: money(cashLeft) })
        : tf('raidUi.moneyLine', { left: money(cashLeft), total: money(partsBudget(s)) })
      for (const { job, b, meta } of rows) {
        const on = picked.has(job)
        b.setAttribute('aria-pressed', String(on))
        const others = chosen.filter((j) => j !== job && !(j.part === job.part && j.index === job.index))
        const problem = on ? null : checkJobs(s, [...others, job], true)
        b.disabled = problem !== null
        const hours = hoursText(job.hours)
        let text = isUnderPart(job.part)
          ? tf('raidUi.underJobLine', { hours, pct: num(job.damage * 100) })
          : isCondPart(job.part)
          ? tf('raidUi.condJobLine', { hours, pct: num(job.damage * 100), after: num(job.after * 100), state: t(`raidUi.state.${job.part}` as StringKey) })
          : tf('raidUi.jobLine', { hours, pct: num(job.damage * 100), after: num(job.after * 100) })
        if (job.spare) text += tf('raidUi.jobSpare', { spare: t(`raidUi.spare.${job.spare}` as StringKey) })
        if (job.cost > 0) text += tf('raidUi.jobCost', { n: money(job.cost) })
        if (problem?.kind === 'spare') text = tf('raidUi.jobNoSpare', { spare: t(`raidUi.spare.${problem.spare}` as StringKey) })
        if (problem?.kind === 'hours') text = `${text} · ${t('raidUi.jobNoHours')}`
        if (problem?.kind === 'money') text = `${text} · ${t('raidUi.jobNoMoney')}`
        meta.textContent = text
      }
    }
    // The crew goes over tomorrow's roads, so a repair can be weighed against the sleep it costs. It's a second or
    // more of driving, so it goes a piece at a time with a breath in between, and stops if the screen has moved on.
    const crewLine = el('p', 'small', t('night.looking'))
    crewLine.setAttribute('aria-live', 'polite')
    const looking = dryRuns(s, raidTruck(s, store.build()))
    const look = () => {
      if (!list.isConnected) return
      const step = looking.next()
      if (!step.done) {
        window.setTimeout(look, NIGHT_BREATH_MS)
        return
      }
      const marked = rows.filter(({ job, b }) => {
        const n = step.value.get(`${job.part}:${job.index}`) ?? 0
        if (n) b.append(el('span', `fix-where ${n >= NIGHTS.likely ? 'hot' : 'warm'}-text`, t(n >= NIGHTS.likely ? 'night.likely' : 'night.might')))
        return n > 0
      })
      crewLine.textContent = t(marked.length ? 'night.looked' : 'night.lookedFine')
    }
    if (jobs.length) window.setTimeout(look, NIGHT_BREATH_MS)
    const done = button(t('raidUi.doneNight'), 'btn start-btn')
    done.addEventListener('click', () => {
      doJobs(s, [...picked])
      morningScreen()
    })
    sync()
    const lead = alone
      ? tf('raidUi.marathonLead', { hours: num(bivouacHours(s)) })
      : tf(rest ? 'raidUi.restDayLead' : 'raidUi.bivouacLead', { hours: num(bivouacHours(s)) })
    // On a marathon night, what helps the driver: being a mechanic, the kit's jack. And what has to wait.
    const helps: HTMLElement[] = []
    if (alone) {
      if (DRIVERS[s.entry.driver].fixTime < 1) helps.push(el('p', 'small cool-text', t('raidUi.marathonMechanic')))
      if (partIn(s.entry.build, 'recovery').jack) helps.push(el('p', 'small cool-text', t('raidUi.marathonJack')))
      if (s.entry.extraSpares) helps.push(el('p', 'small', t('raidUi.marathonRack')))
    }
    show(
      head,
      el('p', 'small', lead),
      ...(sweptIn(s) ? [el('p', 'small hot-text', tf(alone ? 'raidUi.marathonSwept' : 'raidUi.sweptLate', { h: num(RECOVERY.sweepHours) }))] : []),
      ...helps,
      counters,
      el('p', 'small', t(alone ? 'raidUi.marathonWaits' : 'raidUi.slowWearNote')),
      ...(jobs.length ? [crewLine] : []),
      jobs.length ? list : el('p', 'small', t(alone ? 'raidUi.marathonNoJobs' : 'raidUi.noJobs')),
      done, retireButton(),
    )
    focusHead(head)
  }

  // ── 6. Final results ──

  function finalScreen(): void {
    stopTimers()
    const s = state!
    const table = standings(s)
    const pos = table.findIndex((x) => x.who === 'you') + 1
    const mine = table[pos - 1]!.time
    const head = el('h3', 'raid-day', tf('raidUi.final', { raid: t(raidOf(s).name) }))
    const inCareer = career?.entered() ?? false
    const again = button(t(inCareer ? 'raidUi.toGarage' : 'raidUi.again'), 'btn start-btn')
    again.addEventListener('click', () => {
      if (inCareer) career!.finish(s, false)
      entryScreen()
    })
    // A quiet link to the studio's tip page under the button (a studio piece; Kelbo asked for one on
    // every game's end screen, 8 December 2026). It opens in a new tab, so the raid stays where it is.
    const support = el('a', 'support-link', t('footer.support'))
    support.href = SUPPORT_URL
    support.target = '_blank'
    support.rel = 'noopener'
    show(head, el('p', 'readout-line', tf('raidUi.finalPlace', { pos: ordinal(pos), n: String(table.length), time: clock(mine) })), standingsTable(table, null), again, support)
    // In a career the garage's results card has it instead, after the button.
    if (!inCareer) again.before(debriefBlock(debrief(s), s.entry.build, store.year(), true))
    focusHead(head)
    if (!restoring) {
      sound.wake()
      sound.lasted()
      head.after(finishStamp(pos, table.length))
      // src/analytics.ts: a raid run to its end (not when a saved one reopens on its results).
      track('raid_finished', { place: pos, field: table.length, career: inCareer, ...smoothFacts() })
    }
  }

  // A new class or part on the build screen changes what the entry screen shows, and a retune changes the waiting
  // morning's numbers (the pace check, the rocks, getting stuck, the ice, the night). Those take a moment of driving,
  // so they're worked out when the player comes back to the tab, not on every step of a slider.
  const freshen = () => {
    if (morningStale && state?.phase === 'morning' && !run && box.offsetParent !== null) redoMorning()
  }
  store.onChange(() => {
    drawFreeNote()
    if (!state) entryScreen()
    else {
      morningStale = true
      freshen()
    }
  })
  new IntersectionObserver(freshen).observe(box)

  career?.register((next) => {
    // Started from the career panel: bring the Raid tab up.
    showTabFor(box)
    stopTimers()
    run = null
    state = next
    raidId = next.entry.raid
    driver = next.entry.driver
    morningScreen()
  })

  // Back to where the saved raid was: the morning, the bivouac, or the final results.
  if (saves?.raid) {
    restoring = true
    state = saves.raid
    raidId = state.entry.raid
    driver = state.entry.driver
    if (state.phase === 'morning') morningScreen()
    else if (state.phase === 'bivouac') bivouacScreen()
    else finalScreen()
    restoring = false
  } else entryScreen()
  return box
}
