/**
 * Rivals you can see on stage (after 1.36): where your truck meets a rival
 * on the road, how the door rubs are kept with the stage, the clips picked
 * to show the meetings, and where the rival truck stands in a clip. (The
 * rivals' paint is their livery: tests/livery.test.ts.)
 */
import { describe, expect, it } from 'vitest'
import { GRUDGE } from '../src/data/grudges'
import { RIVAL_SHOW } from '../src/data/rivalShow'
import { rivalPlace } from '../src/render/rivalPlace'
import { buyTruck, enterOwn, newCareer } from '../src/sim/career'
import { stockBuild } from '../src/sim/build'
import { placeAt, rivalTrack, stageEncounters, type EncounterRun } from '../src/sim/encounters'
import { dustBumps } from '../src/sim/grudges'
import { legHighlights, type Clip } from '../src/sim/highlight'
import { driveStage, enterRaid, finishStage, raidTruck, startStage, type Leg, type RaidState } from '../src/sim/raid'
import type { RivalStage } from '../src/sim/rivals'

/** Three legs of 10 km. */
const LEGS: Leg[] = [0, 1, 2].map((k) => ({ segments: [{ ground: 'graded', length: 10_000 }], from: k * 10_000, to: (k + 1) * 10_000, par: 600 }))

/** A rival that takes `time` seconds over the stage, evenly, with any trouble. */
function rival(id: string, time: number, trouble: RivalStage['trouble'] = null): RivalStage {
  const lost = trouble?.lost ?? 0
  const splits = [1, 2, 3].map((k) => (time * k) / 3 + (trouble && trouble.leg < k ? lost : 0))
  return { id, splits, time: splits[2]!, trouble, late: false }
}

/** Your truck at an even speed (m/s) over the whole stage, with an optional stop. */
function steadyClock(speed: number, stop?: { at: number; seconds: number }): EncounterRun['clock'] {
  if (!stop) return { at: [0, 30_000], time: [0, 30_000 / speed] }
  const t = stop.at / speed
  return { at: [0, stop.at, stop.at, 30_000], time: [0, t, t + stop.seconds, (30_000 - stop.at) / speed + t + stop.seconds] }
}

function freePlay(): RaidState {
  return enterRaid('winterSprint', stockBuild('light4x4'), 'veteran')
}

describe('a rival on the road', () => {
  it('drives each leg at an even speed and stops for its trouble part-way along its leg', () => {
    const r = rival('a', 1800, { kind: 'tire', leg: 1, lost: 300 })
    const track = rivalTrack(r, LEGS, 0.5)
    expect(track.at(-5)).toBeLessThan(0)
    expect(track.at(300)).toBeCloseTo(5000, 0)
    expect(track.at(600)).toBeCloseTo(10_000, 0)
    // Into leg 2 it stops halfway, for 300 s.
    expect(track.at(900)).toBeCloseTo(15_000, 0)
    expect(track.stopped(1000)).toBe(true)
    expect(track.at(1100)).toBeCloseTo(15_000, 0)
    expect(track.stopped(1250)).toBe(false)
    expect(track.at(r.splits[1]!)).toBeCloseTo(20_000, 0)
    expect(track.at(99_999)).toBe(30_000)
  })

  it('your place is read off the sim\'s clock, standing still at a stop', () => {
    const clock = steadyClock(20, { at: 10_000, seconds: 100 })
    expect(placeAt(clock, 250)).toBeCloseTo(5000, 6)
    expect(placeAt(clock, 520)).toBe(10_000)
    expect(placeAt(clock, 650)).toBeCloseTo(11_000, 6)
    expect(placeAt(clock, 1e6)).toBe(30_000)
  })
})

describe('meetings on a stage', () => {
  const run = (rivals: RivalStage[], clock = steadyClock(20)): EncounterRun => ({ stage: 0, legs: LEGS, clock, rivals, paces: ['steady', 'steady', 'steady'] })

  it('you catch the slower trucks that started ahead, where your truck draws level', () => {
    const state = freePlay()
    // On the first stage you start last: `a` 240 s ahead of you, `b` 120 s.
    const meets = stageEncounters(state, run([rival('a', 1800), rival('b', 1500)]))
    const a = meets.find((e) => e.id === 'a')!
    expect(['pass', 'rub']).toContain(a.kind)
    // 20 t = 16.67 (t + 240), so t = 1200 s, 24 km in: leg 3.
    expect(a.time).toBeGreaterThan(1195)
    expect(a.time).toBeLessThan(1205)
    expect(a.at).toBeCloseTo(24_000, -2)
    expect(a.leg).toBe(2)
    // `b` is as quick as you: never caught.
    expect(meets.some((e) => e.id === 'b')).toBe(false)
  })

  it('a truck stopped with trouble is gone by at the roadside, and one that took a wrong turn is never seen', () => {
    const state = freePlay()
    // `b` would never be caught, but stops for half an hour on leg 2.
    const stopped = stageEncounters(state, run([rival('a', 3000), rival('b', 1400, { kind: 'axle', leg: 1, lost: 1800 })]))
    const b = stopped.filter((e) => e.id === 'b')
    expect(b).toEqual([expect.objectContaining({ kind: 'stopped', trouble: 'axle', leg: 1 })])
    const lost = stageEncounters(state, run([rival('a', 3000), rival('b', 1400, { kind: 'lost', leg: 1, lost: 1800 })]))
    expect(lost.filter((e) => e.id === 'b' && e.kind !== 'passedBy')).toEqual([])
  })

  it('a quicker truck that started behind catches you, but not while you\'re stopped at the roadside', () => {
    const state = freePlay()
    // A second stage: you lead, so you start first and `a` two minutes behind you.
    state.results = [{ time: 1000, paces: ['steady'], stops: [], late: false, limped: false, rivals: [rival('a', 2000)] }]
    const second = (clock: EncounterRun['clock']) => stageEncounters(state, { ...run([rival('a', 1000)], clock), stage: 1 })
    const caught = second(steadyClock(20))
    expect(caught).toEqual([expect.objectContaining({ id: 'a', kind: 'passedBy' })])
    // Stopped for ten minutes at 2 km: it goes by while you're stopped, so there's nothing to show.
    expect(second(steadyClock(20, { at: 2000, seconds: 600 }))).toEqual([])
  })

  it('each truck counts once a stage, and running side by side isn\'t a string of passes', () => {
    const state = freePlay()
    // Two stops of yours let `a` back past twice; only the first catch and the first time it passes you count.
    const clock = { at: [0, 8000, 8000, 16_000, 16_000, 30_000], time: [0, 400, 1000, 1400, 2000, 2700] }
    const meets = stageEncounters(state, run([rival('a', 2600)], clock))
    expect(meets.filter((e) => e.kind === 'pass' || e.kind === 'rub').length).toBeLessThanOrEqual(1)
    for (const kind of ['pass', 'rub', 'passedBy', 'stopped'] as const) expect(meets.filter((e) => e.kind === kind).length).toBeLessThanOrEqual(1)
  })

  it('Push makes a catch end in a door rub more often', () => {
    let steady = 0
    let push = 0
    for (let seed = 1; seed <= 80; seed++) {
      const state = freePlay()
      state.entry.seed = seed
      const field = Array.from({ length: 6 }, (_, k) => rival(`r${k}`, 2000 + k * 50))
      const count = (pace: 'steady' | 'push') =>
        stageEncounters(state, { ...run(field), paces: [pace, pace, pace] }).filter((e) => e.kind === 'rub').length
      steady += count('steady')
      push += count('push')
    }
    expect(push).toBeGreaterThan(steady * (GRUDGE.bumpChance.push / GRUDGE.bumpChance.steady) * 0.6)
  })

  it('a stage keeps its door rubs, and only named drivers remember them', { timeout: 60_000 }, () => {
    let checked = false
    for (let seed = 1; seed <= 12 && !checked; seed++) {
      const c = newCareer(seed)
      c.money = 40_000
      buyTruck(c, 'light4x4')
      const state = enterOwn(c, 'veteran')
      const r = startStage(state, raidTruck(state), 'push')
      driveStage(state, r, ['push', 'push', 'push'])
      const rubs = stageEncounters(state, r).filter((e) => e.kind === 'rub').map((e) => e.id)
      const rec = finishStage(state, r)
      expect(rec.rubs).toEqual(rubs)
      const named = new Set((state.entry.field ?? []).filter((x) => x.driver).map((x) => x.id))
      expect(dustBumps(state, 0)).toEqual(rubs.filter((id) => named.has(id)))
      if (rubs.length) checked = true
    }
    expect(checked).toBe(true)
  })
})

describe('picking the clips to show the meetings', () => {
  it('takes the clip nearest each meeting, and still spreads the rest', () => {
    const fake = (at: number, leg: number, broken = false) =>
      ({ at, leg, broken: broken ? ({ kind: 'tire' } as never) : null }) as unknown as Clip
    const clips = [...Array.from({ length: 20 }, (_, k) => fake(k * 1000 + 300, 0)), fake(4500, 0, true)]
    const picked = legHighlights(clips, 0, 6, [7_100, 7_200, 13_900])
    expect(picked).toHaveLength(6)
    const ats = picked.map((c) => c.at)
    expect(ats).toContain(7_300)
    // The next-nearest for the second meeting at the same place.
    expect(ats).toContain(6_300)
    expect(ats).toContain(14_300)
    expect(ats).toContain(4500)
  })
})

describe('the rival truck in the picture', () => {
  const width = 1.9
  const length = 5

  it('a truck you catch starts ahead in your dust, pulls over to the right and ends up behind', () => {
    const start = rivalPlace('pass', 0, width, length)
    const end = rivalPlace('pass', 1, width, length)
    expect(start.ahead).toBe(RIVAL_SHOW.catchFrom)
    expect(end.ahead).toBe(RIVAL_SHOW.catchTo)
    expect(start.right).toBeLessThan(width)
    // Alongside, it's clear of your truck.
    for (let u = 0; u <= 1; u += 0.01) {
      const p = rivalPlace('pass', u, width, length)
      expect(p.right).toBeGreaterThan(0)
      if (Math.abs(p.ahead) < length) expect(p.right).toBeGreaterThan(width)
    }
  })

  it('a door rub touches as you come level, and a truck coming up behind goes by on the right', () => {
    let touched = false
    for (let u = 0; u <= 1; u += 0.005) {
      const p = rivalPlace('rub', u, width, length)
      if (Math.abs(p.ahead) < length) expect(p.right).toBeLessThan(width + RIVAL_SHOW.rubJolt + 0.01)
      if (Math.abs(p.ahead) < 0.5 && p.right <= width + RIVAL_SHOW.rubJolt + 0.01) touched = true
    }
    expect(touched).toBe(true)
    const from = rivalPlace('passedBy', 0, width, length)
    const to = rivalPlace('passedBy', 1, width, length)
    expect(from.ahead).toBeLessThan(0)
    expect(to.ahead).toBeGreaterThan(0)
    expect(rivalPlace('passedBy', 0.5, width, length).right).toBeGreaterThan(width)
  })

  it('a stopped truck stands still at the roadside', () => {
    expect(rivalPlace('stopped', 0.2, width, length, 12)).toEqual(rivalPlace('stopped', 0.9, width, length, 12))
    expect(rivalPlace('stopped', 0.2, width, length, 12).right).toBeGreaterThan(width)
  })
})
