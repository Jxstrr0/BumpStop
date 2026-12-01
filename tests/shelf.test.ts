/**
 * The parts shelf and what a raid asks for (Kelbo's playtest, 1 December
 * 2026: "fit the part to the scenario, not grind for rep").
 */
import { describe, expect, it } from 'vitest'
import { CAREER, TIERS, UPGRADES } from '../src/data/career'
import { RAIDS } from '../src/data/raids'
import { newSave, readSave } from '../src/persist/save'
import { findPart, partIn, stockBuild } from '../src/sim/build'
import {
  buyTruck, cheapestBuild, fitCost, fitOwn, newCareer, ownRules, sellShelf, sellShelfPart, sellTruck, shelfOf, truckPrice,
} from '../src/sim/career'
import { checkBuild } from '../src/sim/build'
import { raidNeeds } from '../src/sim/raidNeeds'

describe('the parts shelf', () => {
  it('keeps the parts you take off, and puts them back on for nothing', () => {
    const c = newCareer(3)
    c.money = 200_000
    buyTruck(c, 'light4x4')
    const stock = c.own!
    const winter = { ...stock, parts: { ...stock.parts, tires: 'studdedRally', recovery: 'sandLadders' } }
    const studs = partIn(winter, 'tires').cost.light4x4!
    const ladders = partIn(winter, 'recovery').cost.light4x4!
    expect(fitOwn(c, winter)).toBe(studs + ladders)
    // The stock tires went on the shelf; the shovel alone costs nothing, so it isn't kept.
    expect(stock.parts.recovery).toBe('shovelOnly')
    expect(shelfOf(c, 'light4x4')).toEqual([stock.parts.tires])
    // Summer: back to the stock tires (free), studs onto the shelf.
    const summer = { ...c.own!, parts: { ...c.own!.parts, tires: stock.parts.tires } }
    expect(fitCost(c, summer)).toBe(0)
    expect(checkBuild(summer, ownRules(c))).toEqual([])
    expect(fitOwn(c, summer)).toBe(0)
    expect(shelfOf(c, 'light4x4')).toEqual(['studdedRally'])
    // And winter again: still free.
    expect(fitOwn(c, winter)).toBe(0)
    expect(shelfOf(c, 'light4x4')).toEqual([stock.parts.tires])
  })

  it('sells a part off the shelf for half its price, and the whole shelf at once', () => {
    const c = newCareer(4)
    c.money = 200_000
    buyTruck(c, 'light4x4')
    const own = c.own!
    fitOwn(c, { ...own, parts: { ...own.parts, tires: 'heavyPly', dampers: 'twinTube', wheels: 'beadlocks' } })
    const shelf = [...shelfOf(c, 'light4x4')]
    expect(shelf).toEqual(['monotube', 'steelWheels', 'rallyTires'])
    const m = c.money
    const back = sellShelfPart(c, 'light4x4', shelf[0]!)
    expect(back).toBe(Math.round(findPart(shelf[0]!)!.cost.light4x4! * CAREER.resale))
    expect(c.money).toBe(m + back)
    expect(() => sellShelfPart(c, 'light4x4', shelf[0]!)).toThrow()
    expect(sellShelf(c, 'light4x4')).toBeGreaterThan(0)
    expect(shelfOf(c, 'light4x4')).toEqual([])
    expect(c.shelf?.light4x4).toBeUndefined()
  })

  it('selling down when broke sells what comes off rather than shelving it', () => {
    const c = newCareer(5)
    c.money = 200_000
    buyTruck(c, 'light4x4')
    fitOwn(c, { ...c.own!, parts: { ...c.own!.parts, tires: 'heavyPly', engine: 'petrolV8' } })
    c.money = -5000
    const cheap = cheapestBuild(c.own!, c.year)
    const back = -fitCost(c, cheap, { sell: true })
    expect(back).toBeGreaterThan(0)
    expect(-fitOwn(c, cheap, { sell: true })).toBe(back)
    expect(c.money).toBe(-5000 + back)
    expect(shelfOf(c, 'light4x4')).not.toContain('heavyPly')
  })

  it('keeps the shelf when the truck is sold, for the next truck of that class', () => {
    const c = newCareer(6)
    c.money = 200_000
    buyTruck(c, 'light4x4')
    fitOwn(c, { ...c.own!, parts: { ...c.own!.parts, tires: 'heavyPly' } })
    const kept = [...shelfOf(c, 'light4x4')]
    sellTruck(c)
    buyTruck(c, 'light4x4')
    expect(shelfOf(c, 'light4x4')).toEqual(kept)
  })

  it('goes in the save and comes back, and an old save without one has an empty shelf', () => {
    const c = newCareer(7)
    c.money = 200_000
    buyTruck(c, 'light4x4')
    fitOwn(c, { ...c.own!, parts: { ...c.own!.parts, tires: 'heavyPly' } })
    expect(c.shelf).toEqual({ light4x4: ['rallyTires'] })
    const save = { ...newSave(), career: c }
    const back = readSave(JSON.parse(JSON.stringify(save)))
    expect(back.career!.shelf).toEqual(c.shelf)
    const old = JSON.parse(JSON.stringify(save))
    delete old.career.shelf
    expect(readSave(old).career!.shelf).toBeUndefined()
    // Nonsense on the shelf is dropped, never failing the save.
    old.career.shelf = { light4x4: ['rallyTires', 'rallyTires', 'noSuchPart', 'twin', 7], heavy: 'x', sxs: ['wishbone'] }
    expect(readSave(old).career!.shelf).toEqual({ light4x4: ['rallyTires'] })
  })
})

describe('a new garage gets going sooner', () => {
  it('can buy a stock light 4x4 with the money it starts with', () => {
    const c = newCareer(1)
    expect(c.money).toBeGreaterThanOrEqual(truckPrice(c, 'light4x4'))
  })

  it('needs far less reputation than before for the bigger raids and the crew', () => {
    expect(TIERS.national.rep).toBeLessThanOrEqual(6)
    expect(TIERS.long.rep).toBeLessThanOrEqual(30)
    // The first crew and tools are there from the first season.
    expect(Math.max(...UPGRADES.slice(0, 2).map((u) => u.rep))).toBeLessThanOrEqual(3)
  })
})

describe('what a raid asks for', () => {
  const light = stockBuild('light4x4')

  it('asks for studs in winter and ticks them off once fitted', () => {
    const needs = raidNeeds(RAIDS.winterSprint, 'light4x4', light)
    const studs = needs.find((n) => n.id === 'studs')!
    expect(studs.amount).toBeGreaterThan(50)
    expect(studs.fitted).toBe(false)
    expect(studs.from).toBe(1985)
    const fitted = raidNeeds(RAIDS.winterSprint, 'light4x4', { ...light, parts: { ...light.parts, tires: 'studdedRally' } })
    expect(fitted.find((n) => n.id === 'studs')!.fitted).toBe(true)
    expect(needs.some((n) => n.id === 'gravelTires')).toBe(false)
  })

  it('asks for plain tires and guards where the roads call for them, never lamps or spares', () => {
    const autumn = raidNeeds(RAIDS.autumnRaid, 'light4x4', { ...light, parts: { ...light.parts, tires: 'studdedRally' } })
    const ids: string[] = autumn.map((n) => n.id)
    expect(ids).toEqual(expect.arrayContaining(['gravelTires', 'guards']))
    expect(ids).not.toContain('studs')
    // Every truck carries the same lamps and spares (1 December 2026), so the card never asks for them.
    expect(ids).not.toContain('lamps')
    expect(ids).not.toContain('spares')
    expect(autumn.find((n) => n.id === 'gravelTires')!.fitted).toBe(false)
  })

  it('says when a part that does the job first comes out', () => {
    // No bigger shock than the monotube in 1985: the bypass comes in 1986.
    const heat = raidNeeds(RAIDS.longOne, 'light4x4', light).find((n) => n.id === 'heat')!
    expect(heat.from).toBe(1986)
    // Side-by-sides have no hydraulic stops before 2005, like the rest of their parts.
    const sxs = raidNeeds(RAIDS.longOne, 'sxs', stockBuild('sxs')).find((n) => n.id === 'landings')!
    expect(sxs.from).toBeGreaterThanOrEqual(1985)
  })

  it('lists nothing without a truck to check, but still says what the raid wants', () => {
    const needs = raidNeeds(RAIDS.winterRaid, 'heavy', null)
    expect(needs.length).toBeGreaterThan(0)
    expect(needs.every((n) => n.fitted === null)).toBe(true)
  })
})
