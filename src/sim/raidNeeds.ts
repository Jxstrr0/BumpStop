/**
 * What a raid asks for (Kelbo's playtest, 1 December 2026): reads the raid's
 * roads and lists the parts that suit them (`NEEDS` in
 * `src/data/raidNeeds.ts`), with whether the truck has one, and whether one
 * is on sale in this year. Pure: no DOM.
 */
import type { TruckBuild } from '../data/kit'
import type { ClassId } from '../data/classes'
import type { Part, SlotId } from '../data/parts'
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
