import { describe, expect, it } from 'vitest'
import { SHAKEDOWN } from '../src/data/shakedown'
import { SHAKEDOWN_DAYS } from '../src/data/shakedownDays'
import { bestRun, dailyStreak, dayOver, readDaily, tidyDaily, writeDaily, type DailyLog, type DailyRun } from '../src/persist/shakedown'
import { buildTruck } from '../src/sim/build'
import { runLaps } from '../src/sim/laps'
import { handedTruck, medalFor, medalMarks, shakedownDay, shakedownNumber, shakedownRig, sortedTruck } from '../src/sim/shakedown'
import { fromCelsius } from '../src/sim/units'
import { against, dayKey, shareText } from '../src/ui/shakedown'

const run = (distance: number, broke = true): DailyRun => ({ distance, lap: 3, broke: broke ? { kind: 'tire', corner: 2 } : null })

describe('the day', () => {
  it('numbers days from the first one, over months and leap years', () => {
    expect(shakedownNumber(SHAKEDOWN.firstDay)).toBe(1)
    expect(shakedownNumber('2026-12-31')).toBe(8)
    expect(shakedownNumber('2027-01-01')).toBe(9)
    expect(shakedownNumber('2028-03-01')! - shakedownNumber('2028-02-28')!).toBe(2)
  })

  it('has no day before the first one, or for a date that isn’t one', () => {
    expect(shakedownNumber('2026-12-23')).toBeNull()
    expect(shakedownNumber('1970-01-01')).toBeNull()
    expect(shakedownNumber('nonsense')).toBeNull()
  })

  it('is the phone’s own calendar day', () => {
    expect(dayKey(new Date(2027, 0, 5, 23, 59))).toBe('2027-01-05')
  })

  it('gives everyone the same day, changes the next, and starts the list over at its end', () => {
    expect(shakedownDay(4)).toBe(shakedownDay(4))
    expect(shakedownDay(4)).not.toBe(shakedownDay(5))
    expect(shakedownDay(SHAKEDOWN_DAYS.length + 1)).toBe(shakedownDay(1))
  })
})

describe('the list', () => {
  it('has about four months of days, each with medals in order past the truck as handed over', () => {
    expect(SHAKEDOWN_DAYS.length).toBe(120)
    for (const day of SHAKEDOWN_DAYS) {
      const m = medalMarks(day)
      expect(day.best).toBeGreaterThanOrEqual(day.handed * 1.25 - 1)
      expect(m.bronze).toBeGreaterThan(day.handed)
      expect(m.silver).toBeGreaterThan(m.bronze)
      expect(m.gold).toBeGreaterThan(m.silver)
      expect(medalFor(day, day.handed)).toBeNull()
      expect(medalFor(day, day.best)).toBe('gold')
      expect(handedTruck(day)).not.toEqual(sortedTruck(day))
    }
  })

  // If this fails, a change to the sim has moved the distances: make a fresh list (scripts/harness/shakedown.harness.ts).
  it('still drives the way it was checked', () => {
    for (const n of [1, 2, 3]) {
      const day = shakedownDay(n)
      const truck = buildTruck(handedTruck(day))
      const got = runLaps(truck.ride, truck.wear, shakedownRig(day), day.seed, { airTemp: fromCelsius(SHAKEDOWN.airC) })
      expect(got.broken).not.toBeNull()
      expect(Math.round(got.wear.distance)).toBe(day.handed)
    }
  }, 60_000)
})

describe('the log', () => {
  it('counts the farthest run, and the first to last the road', () => {
    expect(bestRun({ runs: [run(4000), run(9000), run(6000)] })).toMatchObject({ n: 2 })
    expect(bestRun(undefined)).toBeNull()
    expect(dayOver({ runs: [run(4000), run(5000)] })).toBe(false)
    expect(dayOver({ runs: [run(4000), run(12000, false)] })).toBe(true)
    expect(dayOver({ runs: [run(1), run(2), run(3)] })).toBe(true)
  })

  it('keeps a streak through today still open, and ends it on a day missed', () => {
    const log: DailyLog = { 3: { runs: [run(1)] }, 5: { runs: [run(1)] }, 6: { runs: [run(1)] }, 7: { runs: [] } }
    expect(dailyStreak(log, 6)).toBe(2)
    expect(dailyStreak(log, 7)).toBe(2)
    expect(dailyStreak(log, 8)).toBe(0)
  })

  it('reads back what it wrote, tuning and all', () => {
    const kept: Record<string, string> = {}
    const store = { getItem: (k: string) => kept[k] ?? null, setItem: (k: string, v: string) => { kept[k] = v } }
    const { front, rear } = handedTruck(shakedownDay(1))
    const log: DailyLog = { 1: { runs: [run(4000), run(9000, false)], tune: { front, rear }, running: true } }
    writeDaily(log, store)
    expect(Object.keys(kept)).toEqual(['bumpstop.daily'])
    expect(readDaily(store)).toEqual(log)
  })

  it('takes a damaged log without stopping', () => {
    const read = (text: string) => readDaily({ getItem: () => text })
    for (const bad of ['', '{', 'null', '7', '[]', '{"1":null}', '{"1":{"runs":7}}', '{"__proto__":{"runs":[]}}', '{"0":{"runs":[]}}']) expect(read(bad)).toEqual({})
    const bent = tidyDaily({ 2: { runs: [{ distance: 'far', lap: 1, broke: null }, { distance: 5, lap: 99, broke: null }, run(700), run(1), run(2)], tune: { front: { springRate: 'x' } }, running: 'yes' } })
    expect(bent).toEqual({ 2: { runs: [run(700)] } })
    expect(readDaily({ getItem: () => { throw new Error('blocked') } })).toEqual({})
  })
})

it('shares the number, the result and the address, and nothing else', () => {
  const day = shakedownDay(2)
  const log: DailyLog = { 1: { runs: [run(5000)] }, 2: { runs: [run(day.handed), run(day.best)] } }
  const text = shareText(log, 2)
  expect(text).toMatch(/^Bump Stop Shakedown #2\nGold: [\d.]+ km\n▫️🥇 2 days in a row\nhttps:\/\/bumpstop\.longlight\.games\/$/)
})

describe('did the tuning help', () => {
  it('sets each run against the best one before it, as shown on screen', () => {
    const made = [run(5939), run(7028), run(6041), run(7024)]
    expect(made.map((_, i) => against(made, i))).toEqual(['', '1.09 km further than run 1.', '0.98 km short of run 2, your best.', 'The same as run 2.'])
  })
})
