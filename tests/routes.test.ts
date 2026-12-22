import { describe, expect, it } from 'vitest'
import { CLASSES } from '../src/data/classes'
import { CALENDAR } from '../src/data/career'
import { LAST_YEAR } from '../src/data/parts'
import { RAID_IDS, RAIDS } from '../src/data/raids'
import { ROUTES } from '../src/data/routes'
import { stockBuild } from '../src/sim/build'
import { eventDays, lastYearsRaid, newCareer, nextRaid, offers } from '../src/sim/career'
import { enterRaid, parTime, raidOf, stageKm, stageLegs } from '../src/sim/raid'
import { cheapestAskBuild, kmOf } from '../src/sim/raidNeeds'
import { raidOn, routeChanges } from '../src/sim/routes'

const routes = RAID_IDS.flatMap((id) => Array.from({ length: 60 }, (_, n) => ({ book: RAIDS[id], raid: raidOn(id, n * 7919 + 1) })))

describe('routes that change each year (fresh idea 5)', () => {
  it('keeps the days, the weather and nightfall, and gives every lake its ice', () => {
    for (const { book, raid } of routes) {
      expect(raid.stages.map((s) => [s.airC, s.dark])).toEqual(book.stages.map((s) => [s.airC, s.dark]))
      expect([raid.marathonAfter, raid.restAfter]).toEqual([book.marathonAfter, book.restAfter])
      for (const s of raid.stages) {
        if (s.segments.some((x) => x.ground === 'ice')) expect(s.ice).toBeDefined()
        for (const x of s.segments) expect(Number.isInteger(x.km) && x.km > 0).toBe(true)
        for (const leg of stageLegs('light4x4', s)) expect(leg.to - leg.from).toBeGreaterThan((stageKm(s) * 1000) / 5)
      }
    }
  })

  it('never drives the same kind of stage twice running, and stays about as long', () => {
    for (const { book, raid } of routes) {
      raid.stages.forEach((s, i) => { if (i) expect(s.tag).not.toBe(raid.stages[i - 1]!.tag) })
      const hours = (r: typeof raid) => r.stages.reduce((sum, s) => sum + parTime('light4x4', s.segments.map((x) => ({ ground: x.ground, length: x.km * 1000 }))), 0)
      expect(hours(raid) / hours(book)).toBeGreaterThan(0.75)
      expect(hours(raid) / hours(book)).toBeLessThan(1.35)
    }
  })

  it('moves the ground enough to notice, nearly every year', () => {
    const quiet = routes.filter(({ book, raid }) => !routeChanges(raid, book).length)
    expect(quiet.length / routes.length).toBeLessThan(0.05)
    for (const { book, raid } of routes) {
      for (const c of routeChanges(raid, book)) {
        expect(Math.abs(c.now - c.before)).toBeGreaterThanOrEqual(ROUTES.tell)
        expect(c.now).toBe(kmOf(raid, [c.ground]))
      }
    }
  })

  it('drives the roadbook in the first season, then a new route each year, the same one every time it is asked', () => {
    const c = newCareer(5)
    CALENDAR.forEach((e, k) => {
      c.next = k
      c.season = 0
      expect(nextRaid(c)).toBe(RAIDS[e.raid])
      expect(lastYearsRaid(c)).toBeNull()
      c.season = 1
      const first = nextRaid(c)
      expect(first.stages).not.toEqual(RAIDS[e.raid].stages)
      expect(eventDays(e)).toBeGreaterThan(first.stages.length)
      c.season = 2
      expect(nextRaid(c).stages).not.toEqual(first.stages)
      expect(lastYearsRaid(c)!.stages).toEqual(first.stages)
    })
  })

  it('a raid under way keeps its route, and one from before routes keeps the roadbook', () => {
    const build = stockBuild('light4x4')
    expect(raidOf(enterRaid('summerRaid', build, 'gravelAce', { seed: 9 }))).toBe(RAIDS.summerRaid)
    const state = structuredClone(enterRaid('summerRaid', build, 'gravelAce', { seed: 9, route: 77 }))
    expect(raidOf(state).stages).toEqual(raidOn('summerRaid', 77).stages)
  })

  it('what a new route asks for still fits on a truck, and every customer pays for it', () => {
    for (const { raid } of routes.filter((_, i) => i % 6 === 0)) {
      for (const cls of CLASSES) for (const year of [cls.from, LAST_YEAR]) expect(cheapestAskBuild(raid, cls.id, year), `${raid.id} ${raid.route} ${cls.id} ${year}`).not.toBeNull()
    }
    const c = newCareer(3)
    c.season = 4
    c.year = 1989
    for (c.next = 0; c.next < CALENDAR.length; c.next++) {
      for (const o of offers(c)) expect(o.budget).toBeGreaterThanOrEqual(cheapestAskBuild(nextRaid(c), o.cls, c.year)!.cost)
    }
  })
})
