/**
 * Night stages (Kelbo, 27 November 2026): the speed the beam allows, hidden
 * ruts that only show up inside it, and the raid stages that run into the
 * dark. Since 1 December 2026 every truck carries the same lamps (the light
 * bar and spot lamps slots came off the build screen).
 */
import { describe, expect, it } from 'vitest'
import { HEADLAMPS, LAMPS, RUTS_PER_KM } from '../src/data/night'
import { RAIDS } from '../src/data/raids'
import { CLEAR } from '../src/data/weather'
import { buildTruck, stockBuild } from '../src/sim/build'
import { buildProfile } from '../src/sim/ground'
import { BEAM, braking, darkFrom, sightSpeed, stopDistance, unseenShare } from '../src/sim/night'
import { driveStage, enterRaid, finishStage, nightOutlook, raidTruck, startStage, type RaidState, type StageRecord } from '../src/sim/raid'
import { Rng } from '../src/sim/rng'
import { readSave, newSave } from '../src/persist/save'

describe('the lamps', () => {
  it('every truck carries the same lamps, and they are not a build slot any more', () => {
    for (const cls of ['light4x4', 'heavy', 'sxs'] as const) {
      const b = stockBuild(cls)
      expect(Object.keys(b.parts)).not.toContain('lightBar')
      expect(Object.keys(b.parts)).not.toContain('spots')
      expect(buildTruck(b).beam).toEqual(BEAM)
    }
  })

  it('the bar lights wide, the spots reach far, and the beam takes the best of each', () => {
    expect(LAMPS.bar.spread).toBeGreaterThan(LAMPS.spots.spread)
    expect(LAMPS.spots.reach).toBeGreaterThan(LAMPS.bar.reach)
    expect(BEAM).toEqual({ reach: LAMPS.spots.reach, spread: LAMPS.bar.spread })
    expect(BEAM.reach).toBeGreaterThan(HEADLAMPS.reach)
    expect(BEAM.spread).toBeGreaterThan(HEADLAMPS.spread)
  })
})

describe('seeing in the dark', () => {
  it('the sight speed stops the truck exactly at the end of the beam', () => {
    for (const reach of [60, 110, 280]) {
      for (const brake of [braking('graded', false), braking('ice', false), braking('ice', true)]) {
        expect(stopDistance(sightSpeed(reach, brake), brake)).toBeCloseTo(reach, 6)
      }
    }
  })

  it('headlamps hold the driver back on fast gravel, and far more on ice; studs help', () => {
    const gravel = sightSpeed(HEADLAMPS.reach, braking('graded', false)) * 3.6
    const ice = sightSpeed(HEADLAMPS.reach, braking('ice', false)) * 3.6
    const iceStuds = sightSpeed(HEADLAMPS.reach, braking('ice', true)) * 3.6
    expect(gravel).toBeGreaterThan(60)
    expect(gravel).toBeLessThan(85)
    expect(ice).toBeLessThan(gravel * 0.6)
    expect(iceStuds).toBeGreaterThan(ice)
  })

  it('a wider beam shows more ruts, and so does slowing down', () => {
    const brake = braking('rough', false)
    const head = { reach: HEADLAMPS.reach, spread: HEADLAMPS.spread }
    const bar = BEAM
    expect(unseenShare(bar, 15, brake)).toBeLessThan(unseenShare(head, 15, brake))
    // Too fast to stop in the beam: even the ruts in it come too late.
    expect(unseenShare(head, 30, brake)).toBeGreaterThan(unseenShare(head, 15, brake))
    expect(unseenShare(head, 10, brake)).toBeCloseTo(1 - HEADLAMPS.spread, 6)
  })
})

describe('hidden ruts in the road', () => {
  it('leave a daytime road exactly as it was', () => {
    const plain = buildProfile('rough', 300, new Rng(5))
    const clear = buildProfile('rough', 300, new Rng(5), { ...CLEAR })
    const noRuts = buildProfile('rough', 300, new Rng(5), { ...CLEAR, ruts: 0 })
    expect(Array.from(clear.left)).toEqual(Array.from(plain.left))
    expect(Array.from(noRuts.right)).toEqual(Array.from(plain.right))
  })

  it('dig dips into the road at night, and leave every other bump where it was', () => {
    const day = buildProfile('graded', 1000, new Rng(9))
    const night = buildProfile('graded', 1000, new Rng(9), { ...CLEAR, ruts: 8 })
    let deepest = 0
    let raised = 0
    for (let i = 0; i < day.left.length; i++) {
      for (const [d, n] of [[day.left[i]!, night.left[i]!], [day.right[i]!, night.right[i]!]] as const) {
        deepest = Math.max(deepest, d - n)
        if (n > d + 1e-12) raised++
      }
    }
    expect(deepest).toBeGreaterThan(0.08)
    expect(raised).toBe(0)
  })
})

describe('night stages in the raids', () => {
  it('the Polar Night Raid gets darker every day and ends with a stage all in the dark', () => {
    const darks = RAIDS.autumnRaid.stages.map((s) => s.dark)
    for (let i = 1; i < darks.length; i++) expect(darks[i]!).toBeLessThan(darks[i - 1]!)
    expect(darks.at(-1)).toBe(0)
  })

  it('summer raids run under the midnight sun; each winter raid has a stage that ends in the dark', () => {
    for (const id of ['summerSprint', 'summerRaid', 'midsummerSprint', 'nationalRaid', 'longOne'] as const) {
      expect(RAIDS[id].stages.every((s) => darkFrom(s) === null), id).toBe(true)
    }
    for (const id of ['winterSprint', 'winterRaid'] as const) {
      expect(RAIDS[id].stages.some((s) => darkFrom(s) !== null), id).toBe(true)
    }
  })

  it('the morning roadbook says what the dark costs on the big lake', () => {
    const spec = RAIDS.winterSprint.stages[2]!
    const truck = buildTruck(stockBuild('light4x4'))
    const o = nightOutlook(spec, truck, 'gravelAce', 'steady')!
    // The lamps reach far enough for the lake, but the ruts off to the sides still come up unseen.
    expect(o.ruts).toBeGreaterThan(10)
    expect(o.seen).toBeCloseTo(o.ruts * BEAM.spread, 6)
    expect(nightOutlook(RAIDS.winterSprint.stages[0]!, truck, 'gravelAce', 'steady')).toBeNull()
  })

  /** Drive the Winter Sprint's big-lake stage (it gets dark halfway). */
  function bigLake(): StageRecord {
    const b = stockBuild('light4x4')
    b.parts.tires = 'studdedRally'
    const state: RaidState = enterRaid('winterSprint', b, 'gravelAce')
    state.stage = 2
    const run = startStage(state, raidTruck(state), 'steady')
    driveStage(state, run, ['steady', 'steady', 'steady'])
    return finishStage(state, run)
  }

  it('in the dark, the lamps show the driver most of the ruts, and the rest are hit', () => {
    const rec = bigLake()
    expect(rec.night).toBeDefined()
    expect(rec.night!.dark).toBeCloseTo(darkFrom(RAIDS.winterSprint.stages[2]!)!, 6)
    expect(rec.night!.unseen).toBeGreaterThan(0)
    expect(rec.night!.seen).toBeGreaterThan(rec.night!.unseen)
    // About as many ruts as the ground in the dark holds.
    const spec = RAIDS.winterSprint.stages[2]!
    const dark = darkFrom(spec)!
    let pos = 0
    let expected = 0
    for (const s of spec.segments) {
      const from = Math.max(pos, dark)
      pos += s.km * 1000
      if (pos > from) expected += (RUTS_PER_KM[s.ground] * (pos - from)) / 1000
    }
    expect(rec.night!.seen + rec.night!.unseen).toBeGreaterThan(expected * 0.8)
  }, 120_000)

  it('a daytime stage keeps no night record, and a save keeps a night one', () => {
    const state = enterRaid('winterSprint', stockBuild('light4x4'), 'gravelAce')
    const run = startStage(state, raidTruck(state), 'conserve')
    driveStage(state, run, ['conserve', 'conserve', 'conserve'])
    const rec = finishStage(state, run)
    expect(rec.night).toBeUndefined()
    // A raid with a night stage behind it goes through a save and back.
    state.results[0] = { ...rec, night: { dark: 50_000, seen: 12.5, unseen: 4.25 } }
    const save = { ...newSave(), raid: state }
    const back = readSave(JSON.parse(JSON.stringify(save)))
    expect(back.raid?.results[0]?.night).toEqual({ dark: 50_000, seen: 12.5, unseen: 4.25 })
  }, 60_000)

  it('an old build with lamps and spares fitted still loads, without them', () => {
    const save = newSave() as unknown as { builds: Record<string, { parts: Record<string, string>; load?: Record<string, unknown> }> }
    const old = save.builds.light4x4!
    old.parts.lightBar = 'ledBar'
    old.parts.spots = 'hidSpots'
    old.parts.spares = 'fullKit'
    old.load = { spares: 'rear-left', tools: 'front-centre', fuel: 0.5 }
    const back = readSave(JSON.parse(JSON.stringify(save)))
    const parts = back.builds.light4x4.parts as Record<string, string>
    expect(parts.lightBar).toBeUndefined()
    expect(parts.spots).toBeUndefined()
    expect(parts.spares).toBeUndefined()
    expect(back.builds.light4x4.load).toEqual({ tools: 'front-centre', fuel: 0.5 })
    expect(buildTruck(back.builds.light4x4).beam).toEqual(BEAM)
  })
})
