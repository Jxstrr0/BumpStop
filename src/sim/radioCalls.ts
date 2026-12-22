/**
 * Decisions on the radio: when the co-driver asks, and what your answer does
 * (numbers and the reasoning: `src/data/radioCalls.ts`). There are three:
 *
 * - **hot**: a shock has just faded. Stop and let it cool, as a crew left to
 *   itself always does, or ease off and drive on, which cooks the oil and
 *   might only fade it again?
 * - **worn**: a well worn part with rough ground ahead. Change it now, with
 *   the spare?
 * - **rough**: nothing wrong, and a rough piece ahead that could hurt at the
 *   wrong pace. Ease off, or send it?
 *
 * "Ease off" and "Send it" move the pace call one step for that piece only.
 */
import { PACES, RAID, ROADSIDE, type JobPart, type PaceId, type RaidGround } from '../data/raids'
import { RADIO_CALLS } from '../data/radioCalls'
import { axleOf } from './condition'
import { detExp } from './det'
import { airNow, clockTick, coolingTime, currentPace, easedPace, fitSpare, groundSpeed, raidSeed, roadsideFix, setOil, standFor, swapSeconds, type RaidState, type StageRun } from './raid'
import { checkGround, type GroundCheck } from './paceCheck'
import { stuckOutlook } from './recovery'
import { hashString, Rng } from './rng'
import { stageOutlook } from './underside'
import { toCelsius } from './units'
import type { BreakEvent } from './wear'

export type CallKind = 'hot' | 'worn' | 'rough'
/** Stop until the shocks cool or nurse them, change the part, ease off, hold the pace, or push. */
export type CallAnswer = 'stop' | 'nurse' | 'change' | 'ease' | 'hold' | 'push'

/** How many pace calls each answer eases off for the rest of the piece (below 0: goes up). */
export const ANSWER_EASE: Readonly<Record<CallAnswer, number>> = { stop: 0, nurse: 1, change: 0, ease: 1, hold: 0, push: -1 }

export interface RadioAsk {
  kind: CallKind
  /** Metres from the start of the stage, and the piece of ground it's about. */
  at: number
  ground: RaidGround
  length: number
  /** The faded shock's corner; or the worn part, its corner and its damage. */
  corner: number
  part: JobPart | null
  damage: number
  /** The fade itself, for the crew to see to if you stop. */
  broken?: BreakEvent
  /** Rough ground at the hardest pace on offer, as worked out to decide whether to ask. */
  hard?: PieceCheck
  /** What you can say, with the seconds each costs against holding the pace (below 0 wins time), if nothing else breaks. */
  answers: { id: CallAnswer; lost: number }[]
}

/** A question answered: kept for the log and the results. */
export interface RadioCall {
  leg: number
  kind: CallKind
  at: number
  /** Where the piece of ground ends (m from the start). */
  to: number
  answer: CallAnswer
  /** Seconds the truck stood or crawled for it (0 when the time is a roadside stop's, or there was none). */
  lost: number
}

const changeTime = (state: RaidState, run: StageRun, part: JobPart) => swapSeconds(state, run, part) * RADIO_CALLS.worn.work

/** The most worn part he'd change now: one with a spare on board, worn enough. */
function wornPart(run: StageRun): { part: JobPart; corner: number; damage: number } | null {
  let best: { part: JobPart; corner: number; damage: number } | null = null
  for (const part of ['tire', 'bottoming', 'axle'] as const) {
    if (run.spares[ROADSIDE[part].spare!] <= 0) continue
    run.wear[part].forEach(({ damage }, corner) => {
      if (damage >= RADIO_CALLS.worn.from && damage > (best?.damage ?? 0)) best = { part, corner, damage }
    })
  }
  return best
}

/** Has he had his say already, this leg or this stage? */
function askedEnough(run: StageRun): boolean {
  return run.calls.length >= RADIO_CALLS.perStage || run.calls.some((c) => c.leg === run.leg)
}

const HOLD = { id: 'hold' as const, lost: 0 }

/** What he asks about the rest of this piece of ground, and what it would cost to ease off for it (nothing to say if the pace is already the gentlest). */
function aboutPiece(state: RaidState, run: StageRun) {
  const { ground, length: whole } = run.legs[run.leg]!.segments[run.seg]!
  const length = whole - run.segDone
  const pace = currentPace(run)
  const seconds = (p: PaceId) => length / groundSpeed(run.truck, state.entry.driver, ground, p)
  const lost = (id: 'ease' | 'push') => seconds(easedPace(pace, ANSWER_EASE[id])) - seconds(pace)
  return {
    about: { at: run.at, ground, length },
    ease: pace === PACES[0] ? [] : [{ id: 'ease' as const, lost: lost('ease') }],
    push: pace === PACES.at(-1) ? [] : [{ id: 'push' as const, lost: lost('push') }],
  }
}

export type PieceCheck = GroundCheck & { wear: number; trouble: number }

/** What this piece does to the truck after an answer: the pace check's figures at that pace, the wear over the piece, and the chance of a rock underneath or getting stuck. */
export function pieceCheck(state: RaidState, run: StageRun, piece: { ground: RaidGround; length: number }, answer: CallAnswer): PieceCheck {
  const pace = easedPace(currentPace(run), ANSWER_EASE[answer])
  const c = checkGround(run.truck, state.entry.driver, piece.ground, pace, toCelsius(airNow(run)))
  const road = [{ ground: piece.ground, km: piece.length / 1000 }]
  const stops = stageOutlook(run.truck, road, pace) + stuckOutlook(run.truck, road, pace).stuck
  return { ...c, wear: (c.wear10 * piece.length) / 10_000, trouble: 1 - detExp(-stops) }
}

/** What the co-driver wants to know before this piece of ground, or null. */
export function radioAsk(state: RaidState, run: StageRun): RadioAsk | null {
  // The first piece of a leg has just had its pace call.
  if (run.seg === 0 || run.segDone > 0 || run.restarts > 0 || askedEnough(run)) return null
  const { about, ease, push } = aboutPiece(state, run)
  if (!RAID.harshGround.includes(about.ground) || about.length < RADIO_CALLS.least) return null
  const worn = wornPart(run)
  if (worn) return { ...about, ...worn, kind: 'worn', answers: [{ id: 'change', lost: changeTime(state, run, worn.part) }, ...ease, HOLD] }
  const { chance, wear, trouble } = RADIO_CALLS.rough
  if (!new Rng(hashString(`${raidSeed(state)}:${run.stage}:${run.leg}:${run.seg}:radio`)).chance(chance)) return null
  const hard = pieceCheck(state, run, about, push.length ? 'push' : 'hold')
  if (hard.oilBand === 'cool' && hard.wear < wear && hard.trouble < trouble) return null
  return { ...about, kind: 'rough', part: null, corner: -1, damage: 0, hard, answers: [...ease, HOLD, ...push] }
}

/** A shock has just faded: stop, or nurse it? Null if there's nothing to ask, and the crew just stops. */
export function fadeAsk(state: RaidState, run: StageRun, broken: BreakEvent): RadioAsk | null {
  if (askedEnough(run)) return null
  const { about, ease } = aboutPiece(state, run)
  if (!ease[0] || about.length < RADIO_CALLS.least) return null
  return { ...about, kind: 'hot', part: null, corner: broken.corner, damage: 0, broken, answers: [{ id: 'stop', lost: coolingTime(run) }, { id: 'nurse', lost: ease[0].lost + RADIO_CALLS.hot.crawl }] }
}

/** Answer him, and drive on. */
export function answerCall(state: RaidState, run: StageRun, answer: CallAnswer): void {
  const { ask } = run
  if (!ask) return
  const { part, corner } = ask
  let lost = 0
  if (answer === 'stop') roadsideFix(state, run, ask.broken!)
  else if (answer === 'nurse') {
    setOil(run, axleOf(corner), run.cond.oil[axleOf(corner)]! + RADIO_CALLS.hot.cooked)
    run.wear.overRed.fill(0)
    lost = RADIO_CALLS.hot.crawl
    standFor(run, lost)
  } else if (answer === 'change' && part) {
    lost = changeTime(state, run, part)
    standFor(run, lost)
    fitSpare(run, part, corner)
  }
  clockTick(run)
  run.nudge = ANSWER_EASE[answer]
  run.calls.push({ leg: run.leg, kind: ask.kind, at: ask.at, to: ask.at + ask.length, answer, lost })
  run.ask = null
  run.status = 'driving'
}
