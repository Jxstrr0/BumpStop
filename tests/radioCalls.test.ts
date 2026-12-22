/** Decisions on the radio (1.59): when the co-driver asks, and what each answer does. */
import { describe, expect, it } from 'vitest'
import { RADIO_CALLS } from '../src/data/radioCalls'
import { stockBuild } from '../src/sim/build'
import { advanceStage, currentPace, driveStage, enterRaid, leaveCheckpoint, raidTruck, startStage, type RaidState, type StageRun } from '../src/sim/raid'
import { answerCall, fadeAsk, type CallAnswer, type CallKind, type RadioAsk } from '../src/sim/radioCalls'
import type { BreakEvent } from '../src/sim/wear'

/** The Blackfly Classic in a stock light 4x4, at the start of one of its stages. */
function morning(stage: number): { state: RaidState; run: StageRun } {
  const state = enterRaid('summerRaid', stockBuild('light4x4'), 'gravelAce')
  state.stage = stage
  return { state, run: startStage(state, raidTruck(state), 'steady') }
}

/** Drive on until he asks something (of this kind), or the stage is over. */
function toAsk(state: RaidState, run: StageRun, kind?: CallKind): RadioAsk | null {
  for (;;) {
    if (run.ask && (!kind || run.ask.kind === kind)) return run.ask
    if (run.status === 'finished') return null
    if (run.ask) answerCall(state, run, run.ask.kind === 'hot' ? 'stop' : 'hold')
    else if (run.status === 'checkpoint') leaveCheckpoint(run, 'steady')
    else advanceStage(state, run)
  }
}

const has = (ask: RadioAsk, id: CallAnswer) => ask.answers.some((a) => a.id === id)

describe('when he asks', () => {
  it('never holds up a truck driven out of sight', () => {
    const { state, run } = morning(2)
    driveStage(state, run, ['steady', 'steady', 'steady'])
    expect(run.status).toBe('finished')
    expect(run.calls).toEqual([])
  })

  it('at most once a leg and twice a stage, and holding the pace drives the same stage as not being asked', () => {
    for (const stage of [1, 2, 3]) {
      const plain = morning(stage)
      driveStage(plain.state, plain.run, ['steady', 'steady', 'steady'])
      const { state, run } = morning(stage)
      run.asks = true
      expect(toAsk(state, run, 'none' as CallKind)).toBeNull()
      expect(run.calls.length).toBeLessThanOrEqual(RADIO_CALLS.perStage)
      expect(new Set(run.calls.map((c) => c.leg)).size).toBe(run.calls.length)
      expect(run.time).toBeCloseTo(plain.run.time, 6)
      expect(run.stops).toEqual(plain.run.stops)
      expect(run.wear).toEqual(plain.run.wear)
    }
  }, 60_000)
})

describe('what the answers do', () => {
  it('easing off or sending it moves the pace for that piece of ground only', () => {
    for (const [id, pace] of [['ease', 'conserve'], ['push', 'push']] as const) {
      const { state, run } = morning(2)
      run.asks = true
      const ask = toAsk(state, run, 'rough')!
      const lost = ask.answers.find((a) => a.id === id)!.lost
      expect(Math.sign(lost)).toBe(id === 'ease' ? 1 : -1)
      answerCall(state, run, id)
      expect(run.status).toBe('driving')
      expect(currentPace(run)).toBe(pace)
      const { seg, leg } = run
      while (run.status === 'driving' && run.seg === seg && run.leg === leg) advanceStage(state, run)
      expect(run.nudge).toBe(0)
    }
  }, 30_000)

  it('changing a worn part now uses the spare and takes less time than after a break', () => {
    const { state, run } = morning(2)
    run.asks = true
    run.wear.tire[2]!.damage = 0.8
    const ask = toAsk(state, run, 'worn')!
    expect(ask).toMatchObject({ part: 'tire', corner: 2 })
    const { time } = run
    const spares = run.spares.tire
    answerCall(state, run, 'change')
    expect(run.spares.tire).toBe(spares - 1)
    expect(run.wear.tire[2]!.damage).toBe(0)
    expect(run.time - time).toBeCloseTo(ask.answers.find((a) => a.id === 'change')!.lost, 6)
    // No spare, no question about it.
    const bare = morning(2)
    bare.run.asks = true
    bare.run.wear.tire[2]!.damage = 0.8
    bare.run.spares.tire = 0
    expect(toAsk(bare.state, bare.run, 'worn')).toBeNull()
  }, 30_000)

  it('a faded shock: stopping is the stop the crew makes anyway, nursing it cooks the oil', () => {
    const at = () => {
      const { state, run } = morning(1)
      run.oil.fill(run.truck.ride.rear.damper.redLine + 5)
      const broken: BreakEvent = {
        kind: 'fade', corner: 2, zone: null, t: 0, distance: 0, speed: 15, value: 0, limit: 0, fatigue: false, estimated: false,
      }
      const ask = fadeAsk(state, run, broken)!
      run.ask = ask
      run.status = 'asking'
      return { state, run, ask }
    }
    const a = at()
    expect(has(a.ask, 'stop') && has(a.ask, 'nurse')).toBe(true)
    const stops = a.run.stops.length
    answerCall(a.state, a.run, 'stop')
    expect(a.run.stops.length).toBe(stops + 1)
    expect(a.run.stops.at(-1)).toMatchObject({ kind: 'fade', fix: 'cool' })
    const b = at()
    const oil = b.run.cond.oil.slice()
    answerCall(b.state, b.run, 'nurse')
    expect(b.run.stops.length).toBe(stops)
    expect(b.run.cond.oil[1]! - oil[1]!).toBeCloseTo(RADIO_CALLS.hot.cooked, 6)
    expect(currentPace(b.run)).toBe('conserve')
  }, 30_000)
})
