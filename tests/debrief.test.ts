/** The driver's debrief (1.58): what stopped the truck, what it cost, and what would have helped. */
import { describe, expect, it } from 'vitest'
import { partIn, stockBuild } from '../src/sim/build'
import { debrief } from '../src/sim/debrief'
import { enterRaid, raidOf, type RaidState, type Stop } from '../src/sim/raid'
import { stopFix } from '../src/ui/fixes'

const stop = (over: Partial<Stop>): Stop => ({ leg: 0, at: 1000, kind: 'tire', corner: 0, zone: null, lost: 600, fix: 'spare', estimated: false, ...over })

/** A finished raid without driving it: these stops on each stage, every rival on `theirs` seconds a stage. */
function done(stops: Stop[][], theirs: number[], late: number[] = []): RaidState {
  const state = enterRaid('winterSprint', stockBuild('light4x4'), 'veteran')
  state.results = raidOf(state).stages.map((_, k) => ({
    time: 10_000 + (stops[k] ?? []).reduce((sum, s) => sum + s.lost, 0),
    paces: ['steady', 'steady', 'steady'], stops: stops[k] ?? [], late: late.includes(k), limped: false,
    rivals: theirs.map((time, i) => ({ id: `r${i}`, splits: [1, 2, time] as [number, number, number], time, trouble: null, late: false })),
  }))
  state.stage = state.results.length
  state.phase = 'done'
  return state
}

describe('the debrief', () => {
  it('has nothing to complain of after a clean raid', () => {
    const d = debrief(done([], [11_000]))
    expect(d).toMatchObject({ stops: 0, lost: 0, without: null, troubles: [] })
    // A stock truck rides like a stock truck.
    expect(d.ride).toBeNull()
  })

  it('puts the same trouble at the same end together, costliest first, three at most', () => {
    const d = debrief(done([
      [stop({ at: 1000, corner: 2 }), stop({ at: 5000, corner: 3 }), stop({ kind: 'axle', lost: 2000 })],
      [stop({ corner: 0 }), stop({ kind: 'frame', corner: -1, zone: 'rear', lost: 100 })],
    ], [9_000]))
    expect(d.stops).toBe(5)
    expect(d.lost).toBe(3900)
    expect(d.troubles.map((x) => [x.first.kind, x.first.corner, x.count, x.lost, x.stage])).toEqual([
      ['axle', 0, 1, 2000, 0], ['tire', 2, 2, 1200, 0], ['tire', 0, 1, 600, 1],
    ])
  })

  it('says where you would have been without the stops, only when it is better', () => {
    // 30,600 s against 30,300 and 29,000: the 600 s stop cost one place.
    expect(debrief(done([[stop({})]], [10_100, 9_667])).without).toBe(2)
    expect(debrief(done([[stop({})]], [9_000])).without).toBeNull()
    // Towed in: that stage's time is the closing time, so taking off the stops says nothing.
    expect(debrief(done([[stop({})]], [10_100], [0])).without).toBeNull()
  })

  it('names the ground under the stop', () => {
    const { segments } = raidOf(done([], [1])).stages[0]!
    const at = segments[0]!.km * 1000
    expect(debrief(done([[stop({ at: at - 1 })]], [1])).troubles[0]!.ground).toBe(segments[0]!.ground)
    expect(debrief(done([[stop({ at })]], [1])).troubles[0]!.ground).toBe(segments[1]!.ground)
  })
})

describe('what would have helped', () => {
  const stock = stockBuild('light4x4')
  const withPart = (slot: 'protection' | 'recovery' | 'tires', id: string) => ({ ...stock, parts: { ...stock.parts, [slot]: id } })

  it('is always something the truck does not have yet', () => {
    expect(stopFix(stop({ kind: 'sump', corner: -1 }), withPart('protection', 'noGuards'), 1985).text).toBe('fix.skidPlates')
    expect(stopFix(stop({ kind: 'diff', corner: -1 }), withPart('protection', 'skidPlates'), 1985).text).toBe('fix.fullArmour')
    expect(stopFix(stop({ kind: 'tank', corner: -1 }), withPart('protection', 'fullArmour'), 1985).text).toBe('fix.rideHeight')
    expect(stopFix(stop({ kind: 'bogged', corner: -1 }), withPart('recovery', 'shovelOnly'), 1985).text).toBe('fix.recoveryKit')
    expect(stopFix(stop({ kind: 'bogged', corner: -1 }), withPart('recovery', 'cableWinch'), 1985).text).toBe('fix.lessPressure')
    expect(stopFix(stop({ kind: 'slide', corner: -1 }), withPart('tires', 'rallyTires'), 1985).text).toBe('fix.studs')
    expect(stopFix(stop({ kind: 'slide', corner: -1 }), withPart('tires', 'studdedRally'), 1985)).toEqual({ text: 'fix.slower', jump: null })
  })

  it('goes to the end of the truck that broke', () => {
    expect(partIn(stock, 'tires')).toBeDefined()
    expect(stopFix(stop({ corner: 3 }), stock, 1985)).toEqual({ text: 'fix.tirePressure', jump: { kind: 'slider', end: 'rear', key: 'tirePressure' } })
  })
})
