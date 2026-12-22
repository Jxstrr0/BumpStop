/**
 * Good suspension is faster (Kelbo, 22 December 2026): how a truck rides on
 * each ground sets how fast its driver takes it.
 */
import { describe, expect, it } from 'vitest'
import { CLASSES } from '../src/data/classes'
import type { AxleSettings } from '../src/data/kit'
import { STEADY_KMH, type RaidGround } from '../src/data/raids'
import { RIDE_FEEL } from '../src/data/rideFeel'
import { buildTruck, stockBuild, tidyBuild, type BuiltTruck } from '../src/sim/build'
import { newCondition, wornTruck } from '../src/sim/condition'
import { groundSpeed } from '../src/sim/raid'
import { rideFeel } from '../src/sim/rideFeel'
import { rideText } from '../src/ui/paceCheck'

/** The stock light 4x4 with the same change made to both axles. */
function tuned(change: Partial<AxleSettings>): BuiltTruck {
  const b = stockBuild('light4x4')
  return buildTruck(tidyBuild({ ...b, front: { ...b.front, ...change }, rear: { ...b.rear, ...change } }))
}

describe('ride feel', () => {
  const stock = buildTruck(stockBuild('light4x4'))

  it('is exactly 1 for every stock truck on every ground, so the Steady speeds still mean what they say', () => {
    for (const c of CLASSES) {
      const truck = buildTruck(stockBuild(c.id))
      for (const g of Object.keys(STEADY_KMH[c.id]) as RaidGround[]) expect(rideFeel(truck, g), `${c.id} on ${g}`).toBe(1)
    }
  })

  it('makes a well-damped truck faster and an underdamped one slower, inside the limits', () => {
    const good = tuned({ rebound: 4 })
    const bad = tuned({ rebound: -4 })
    for (const g of ['rough', 'whoops', 'jumps'] as const) {
      expect(rideFeel(good, g), g).toBeGreaterThan(1.01)
      expect(rideFeel(bad, g), g).toBeLessThan(0.99)
      expect(rideFeel(good, g)).toBeLessThanOrEqual(RIDE_FEEL.limits[1])
      expect(rideFeel(bad, g)).toBeGreaterThanOrEqual(RIDE_FEEL.limits[0])
      expect(groundSpeed(good, 'veteran', g, 'steady')).toBeGreaterThan(groundSpeed(bad, 'veteran', g, 'steady'))
    }
  })

  it('wants different tunes on different ground: soft springs pay on a graded road and cost on rocks', () => {
    const soft = tuned({ springRate: stockBuild('light4x4').rear.springRate * 0.8 })
    expect(rideFeel(soft, 'graded')).toBeGreaterThan(1.01)
    expect(rideFeel(soft, 'rocks')).toBeLessThan(0.99)
  })

  it('slows a truck down as its shocks tire', () => {
    const c = newCondition()
    c.oil.fill(1)
    const tired = wornTruck(stock, c)
    const over = (['rough', 'whoops', 'jumps'] as RaidGround[]).map((g) => rideFeel(tired, g))
    expect(Math.max(...over)).toBeLessThan(1)
  })

  it('leaves lake ice alone, where only grip counts', () => {
    expect(rideFeel(tuned({ rebound: -4 }), 'ice')).toBe(1)
  })

  it('gives the same answer every time, whatever was asked in between', () => {
    const a = rideFeel(tuned({ rebound: 3 }), 'rough')
    rideFeel(stock, 'rocks')
    expect(rideFeel(tuned({ rebound: 3 }), 'rough')).toBe(a)
  })

  it('says it in plain words', () => {
    expect(rideText(12.5, 1.08, 'rough')).toBe('Rough gravel: 45 km/h, 8% faster than a stock truck.')
    expect(rideText(12.5, 0.95, 'rough')).toBe('Rough gravel: 45 km/h, 5% slower than a stock truck.')
    expect(rideText(12.5, 1.004, 'rough')).toBe('Rough gravel: 45 km/h, like a stock truck.')
  })
})
