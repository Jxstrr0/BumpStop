/**
 * Every customer job can be done with everything its raid asks for (Kelbo's
 * playtest, 1 December 2026). A privateer's 1985 Winter Raid job had a
 * 26,500 cr. budget, but a light 4x4 with studs, skid plates, a jack, sand
 * ladders, lamps and the full spares kit cost at least 30,900 cr. (Lamps and
 * spares came off the build screen on 1 December 2026: every truck carries
 * them now, so the card no longer asks for them.)
 *
 * This scans every raid, class and year: a truck that ticks every ask on the
 * card must fit the class's weight window, and every customer's budget must
 * cover one.
 */
import { describe, expect, it } from 'vitest'
import { CALENDAR } from '../src/data/career'
import { CLASSES } from '../src/data/classes'
import { LAST_YEAR } from '../src/data/parts'
import { RAIDS } from '../src/data/raids'
import { checkBuild, massAndCost, stockBuild } from '../src/sim/build'
import { newCareer, offers } from '../src/sim/career'
import { cheapestAskBuild, needOnSale, raidNeeds } from '../src/sim/raidNeeds'

describe('What a raid asks for can all go on one truck', () => {
  it('in every raid, class and year from 1985 to 2025, inside the weight window', () => {
    for (const cls of CLASSES) {
      for (const raid of Object.values(RAIDS)) {
        for (let year = cls.from; year <= LAST_YEAR; year++) {
          const ask = cheapestAskBuild(raid, cls.id, year)
          expect(ask, `${cls.id} ${raid.id} ${year}`).not.toBeNull()
          const b = { ...stockBuild(cls.id), parts: ask!.parts }
          // A real, legal truck: every part on sale that year and the weight in the window.
          expect(checkBuild(b, { year, budget: Infinity }), `${cls.id} ${raid.id} ${year}`).toEqual([])
          expect(massAndCost(b)).toEqual({ mass: ask!.mass, cost: ask!.cost })
          // And it ticks every ask whose part is out.
          for (const n of raidNeeds(raid, cls.id, b)) if (needOnSale(n, year)) expect(n.fitted, `${cls.id} ${raid.id} ${year} ${n.id}`).toBe(true)
        }
      }
    }
  })

  it('and every customer’s budget pays for it', () => {
    for (let seed = 0; seed < 12; seed++) {
      for (let year = 1985; year <= LAST_YEAR; year += 4) {
        const c = newCareer(seed)
        c.year = year
        for (let e = 0; e < CALENDAR.length; e++) {
          c.next = e
          for (const o of offers(c)) {
            const ask = cheapestAskBuild(RAIDS[CALENDAR[e]!.raid], o.cls, year)!
            expect(o.budget, `${seed} ${year} ${CALENDAR[e]!.raid} ${o.cls}`).toBeGreaterThanOrEqual(ask.cost)
          }
        }
      }
    }
  })

  it('the 1985 Winter Raid job Kelbo hit now has room', () => {
    const ask = cheapestAskBuild(RAIDS.winterRaid, 'light4x4', 1985)!
    expect(ask.mass).toBeLessThanOrEqual(CLASSES.find((c) => c.id === 'light4x4')!.maxMass)
    expect(ask.parts.tires).toBe('studdedRally')
    expect(ask.parts.recovery).toBe('laddersJack')
  })
})
