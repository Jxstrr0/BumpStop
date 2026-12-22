/**
 * Where the time went, on the checkpoint card (playtest of 22 December 2026):
 * a rock stop cost 15 minutes and the card never said so.
 */
import { describe, expect, it } from 'vitest'
import { stockBuild } from '../src/sim/build'
import { advanceStage, enterRaid, leaveCheckpoint, raidTruck, startStage, type StageRun } from '../src/sim/raid'
import { legTimeLines } from '../src/ui/raid'

const start = () => {
  const state = enterRaid('midsummerSprint', stockBuild('light4x4'), 'gravelAce')
  return { state, run: startStage(state, raidTruck(state), 'steady') }
}

const stop = (run: StageRun, lost: number) =>
  run.stops.push({ leg: run.leg, at: 43_200, kind: 'diff', corner: -1, zone: null, lost, fix: 'patch', estimated: false })

describe('the checkpoint card says where the time went', () => {
  it('a rock stop shows at its own checkpoint, with its minutes, and not at the others', () => {
    const { state, run } = start()
    const cards: string[][] = []
    while (run.status !== 'finished') {
      advanceStage(state, run)
      if (run.status !== 'checkpoint') continue
      cards.push(legTimeLines(run))
      leaveCheckpoint(run, 'steady')
    }
    // This stage in a stock light 4x4: a clean first leg, then a rock dents the oil pan on the second.
    expect(cards).toHaveLength(2)
    expect(cards[0]).toEqual([])
    expect(cards[1]![0]).toMatch(/^Time lost on this leg: 12:\d\d\.$/)
    expect(cards[1]![1]).toMatch(/a rock got under the truck and dented the oil pan\. The crew patched it\. 12:00 lost\.$/)
  }, 30_000)

  it('one cost is one line, with no total over it', () => {
    const { run } = start()
    stop(run, 15 * 60)
    expect(legTimeLines(run)).toEqual(['km 43.2: a rock got under the truck and dented the diff. The crew patched it. 15:00 lost.'])
  })

  it('adds up stops, radio answers, leaks and fuel, for this leg only', () => {
    const { run } = start()
    stop(run, 15 * 60)
    Object.assign(run, { leak: 60, fuel: 300, fuelStops: 1, status: 'checkpoint' })
    leaveCheckpoint(run, 'steady')
    expect(legTimeLines(run)).toEqual([])
    run.calls.push({ leg: 1, kind: 'worn', at: 50_000, to: 55_000, answer: 'change', lost: 240 })
    run.calls.push({ leg: 1, kind: 'rough', at: 60_000, to: 65_000, answer: 'ease', lost: 0 })
    run.leak += 30
    run.fuel += 300
    run.fuelStops++
    expect(legTimeLines(run)).toEqual([
      'Time lost on this leg: 9:30.',
      'km 50.0, on the radio: change it now. 4:00 lost.',
      'Stops to top up leaks from the dents under the truck: 0:30.',
      'Fuel stops: 1, 5:00 in all.',
    ])
  })
})
