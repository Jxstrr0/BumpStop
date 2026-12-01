/**
 * What a raid asks for (Kelbo's playtest, 1 December 2026): reads the raid's
 * roads and lists the parts that suit them (`NEEDS` in
 * `src/data/raidNeeds.ts`), with whether the truck has one, and whether one
 * is on sale in this year. Pure: no DOM.
 */
import { CLASSES, type ClassId } from '../data/classes'
import { KITS, type TruckBuild } from '../data/kit'
import { SLOTS, type Part, type SlotId } from '../data/parts'
import type { Raid, RaidGround } from '../data/raids'
import { NEEDS, NEED_RULES, type NeedId, type NeedSpec } from '../data/raidNeeds'
import { partIn, partOnSale, partsFor } from './build'

export interface RaidNeed extends NeedSpec {
  /** How much of it the raid has: kilometres, or stages for the spares. */
  amount: number
  /** The truck has a part that does the job (null with no truck to check). */
  fitted: boolean | null
  /** The first year a part that does the job comes out for this class, or null if none ever does. */
  from: number | null
}

/** Kilometres of the given grounds over the whole raid. */
function kmOf(raid: Raid, grounds: readonly RaidGround[]): number {
  let km = 0
  for (const st of raid.stages) for (const seg of st.segments) if (grounds.includes(seg.ground)) km += seg.km
  return km
}

/** Does this part do the job? Each need looks at its own slot's part. */
function does(id: NeedId, p: Part, marathon: boolean): boolean {
  switch (id) {
    case 'studs':
      return p.slot === 'tires' && p.studded
    case 'gravelTires':
      return p.slot === 'tires' && !p.studded
    case 'heat':
      return p.slot === 'dampers' && p.heat >= NEED_RULES.heatAtLeast
    case 'landings':
      return p.slot === 'bumpStops' && p.strength >= NEED_RULES.bumpStopAtLeast
    case 'guards':
      return p.slot === 'protection' && p.id !== 'noGuards'
    case 'lift':
      return p.slot === 'recovery' && (p.jack || p.winch !== 'none')
    case 'dig':
      return p.slot === 'recovery' && (p.boards !== 'none' || p.winch !== 'none')
    case 'lamps':
      return (p.slot === 'lightBar' || p.slot === 'spots') && p.reach > 0
    case 'spares':
      return p.slot === 'spares' && Math.min(p.carries.tire, p.carries.shock, p.carries.cv) >= (marathon ? NEED_RULES.marathonSpares : 1)
  }
}

/** The slots a need checks: lamps can be the light bar or the spots. */
function slotsOf(spec: NeedSpec): SlotId[] {
  return spec.id === 'lamps' ? ['lightBar', 'spots'] : [spec.slot]
}

/** How much of each thing the raid has, and whether that's enough to ask for the part (0 = not asked). */
function amounts(raid: Raid): Record<NeedId, number> {
  const winterKm = kmOf(raid, ['ice', 'snow', 'iceHeaves'])
  const rocks = kmOf(raid, ['rocks'])
  const ask = (v: number, at: number) => (v >= at ? v : 0)
  return {
    studs: raid.season === 'winter' ? ask(winterKm, NEED_RULES.studsKm) : 0,
    // Studs do nothing on gravel and weigh more: a summer raid asks for plain tires.
    gravelTires: raid.season === 'summer' ? kmOf(raid, ['graded', 'washboard', 'rough', 'whoops', 'rocks', 'jumps']) : 0,
    heat: ask(kmOf(raid, ['washboard']), NEED_RULES.heatKm),
    landings: ask(kmOf(raid, ['jumps', 'whoops']), NEED_RULES.landingsKm),
    guards: ask(rocks, NEED_RULES.rocksKm),
    lift: ask(rocks, NEED_RULES.rocksKm),
    dig: ask(kmOf(raid, ['snow']), NEED_RULES.snowKm),
    lamps: raid.stages.filter((st) => st.dark !== undefined).length,
    spares: ask(raid.stages.length, NEED_RULES.sparesStages),
  }
}

/**
 * What the raid asks for, in the card's order, for a class. With a build,
 * each says whether the truck has it; `from` says when one first comes out.
 */
export function raidNeeds(raid: Raid, cls: ClassId, b: TruckBuild | null): RaidNeed[] {
  const marathon = (raid.marathonAfter?.length ?? 0) > 0
  const amount = amounts(raid)
  const out: RaidNeed[] = []
  for (const spec of NEEDS) {
    const n = amount[spec.id]
    if (n <= 0) continue
    const slots = slotsOf(spec)
    const good = slots.flatMap((slot) => partsFor(cls, slot)).filter((p) => does(spec.id, p, marathon))
    const fitted = b ? slots.some((slot) => does(spec.id, partIn(b, slot), marathon)) : null
    const from = good.length ? Math.min(...good.map((p) => p.year)) : null
    // A marathon night asks for the full kit: the driver fixes the truck alone, with only what it carries.
    const words = spec.id === 'spares' && marathon ? { title: 'need.fullSpares', why: 'need.fullSparesWhy' } as const : {}
    out.push({ ...spec, ...words, amount: Math.round(n), fitted, from })
  }
  return out
}

/** Is a part that does the job on sale in `year` (dev mode's unlock counts)? */
export function needOnSale(need: RaidNeed, year: number): boolean {
  return need.from !== null && partOnSale({ year: need.from }, year)
}

/** The cheapest truck that ticks every ask on the raid's card, if one fits the class's weight window. */
export interface AskBuild {
  /** One part id per slot. */
  parts: Record<SlotId, string>
  /** As built, kg. */
  mass: number
  /** Every part bought new, cr. */
  cost: number
}

/**
 * The cheapest set of parts on sale in `year` that ticks every ask on the
 * raid's card (the asks whose part is out by then) and still sits inside
 * the class's weight window. Null if there isn't one: then the card asks
 * for more than a truck can carry. A customer's budget is never set below
 * this (`makeContracts` in `src/sim/career.ts`), and
 * `tests/raidNeedsReachable.test.ts` checks every raid, class and year has one.
 *
 * Each slot is picked on its own except the lamps, which can be the light
 * bar or the spots, so those two go together. The rest is a knapsack over
 * whole kilograms: the cheapest way to reach each total weight.
 */
export function cheapestAskBuild(raid: Raid, cls: ClassId, year: number): AskBuild | null {
  const marathon = (raid.marathonAfter?.length ?? 0) > 0
  const asked = raidNeeds(raid, cls, null).filter((n) => n.from !== null && partOnSale({ year: n.from }, year))
  const kit = KITS[cls]
  const klass = CLASSES.find((c) => c.id === cls)
  if (!klass) throw new RangeError(`Unknown class ${cls}`)
  const onSale = (slot: SlotId) => partsFor(cls, slot).filter((p) => partOnSale(p, year))
  // Does this part pass every ask that looks at its slot (lamps are checked on the pair)?
  const passes = (p: Part) => asked.every((n) => n.id === 'lamps' || n.slot !== p.slot || does(n.id, p, marathon))
  type Choice = { ids: [SlotId, string][]; mass: number; cost: number }
  const groups: Choice[][] = []
  for (const slot of SLOTS) {
    if (slot === 'lightBar' || slot === 'spots') continue
    groups.push(onSale(slot).filter(passes).map((p) => ({ ids: [[slot, p.id]], mass: p.mass[cls] as number, cost: p.cost[cls] as number })))
  }
  const lamps = asked.some((n) => n.id === 'lamps')
  const pairs: Choice[] = []
  for (const bar of onSale('lightBar')) {
    for (const spot of onSale('spots')) {
      if (lamps && !does('lamps', bar, marathon) && !does('lamps', spot, marathon)) continue
      pairs.push({ ids: [['lightBar', bar.id], ['spots', spot.id]], mass: (bar.mass[cls] as number) + (spot.mass[cls] as number), cost: (bar.cost[cls] as number) + (spot.cost[cls] as number) })
    }
  }
  groups.push(pairs)
  // The cheapest way to each total weight so far (kg, rounded), with the parts that get there.
  let best = new Map<number, Choice>([[Math.round(kit.baseMass), { ids: [], mass: kit.baseMass, cost: 0 }]])
  for (const group of groups) {
    const next = new Map<number, Choice>()
    for (const sofar of best.values()) {
      for (const c of group) {
        const mass = sofar.mass + c.mass
        if (mass > klass.maxMass) continue
        const key = Math.round(mass)
        const cost = sofar.cost + c.cost
        const had = next.get(key)
        if (!had || cost < had.cost) next.set(key, { ids: [...sofar.ids, ...c.ids], mass, cost })
      }
    }
    best = next
  }
  let pick: Choice | null = null
  for (const c of best.values()) if (c.mass >= klass.minMass && (!pick || c.cost < pick.cost)) pick = c
  return pick ? { parts: Object.fromEntries(pick.ids) as Record<SlotId, string>, mass: pick.mass, cost: pick.cost } : null
}
