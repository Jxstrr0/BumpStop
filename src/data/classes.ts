/**
 * The three truck classes, all in from day one (Kelbo, 25 November 2026).
 * Weights are the class limits in kilograms, from the plan's Classes table.
 * Their parts and settings are in `src/data/parts.ts` and `src/data/kit.ts`;
 * their rivals arrive with the raids.
 */
import type { StringKey } from './strings'

export type ClassId = 'light4x4' | 'heavy' | 'sxs'

export interface TruckClass {
  id: ClassId
  /** Lightest the truck may be, ready to race (kg). */
  minMass: number
  /** Heaviest the truck may be, ready to race (kg). */
  maxMass: number
  name: StringKey
  blurb: StringKey
  /**
   * First year the class races (real history, Kelbo, 28 November 2026):
   * sporty side-by-sides only appeared around 2005, so before then there
   * are no side-by-side raids, contracts or trucks to buy.
   */
  from: number
}

// The top of each weight window went up 5% (Kelbo, 1 December 2026: "a bit more forgiving for parts"),
// so a slightly better kit fits: it was 2,100, 10,000 and 1,100 kg.
export const CLASSES: readonly TruckClass[] = [
  { id: 'light4x4', minMass: 1800, maxMass: 2200, name: 'class.light4x4', blurb: 'class.light4x4Text', from: 1985 },
  { id: 'heavy', minMass: 8500, maxMass: 10500, name: 'class.heavy', blurb: 'class.heavyText', from: 1985 },
  { id: 'sxs', minMass: 900, maxMass: 1150, name: 'class.sxs', blurb: 'class.sxsText', from: 2005 },
]

/** The first year a class races. */
export function classFrom(cls: ClassId): number {
  return CLASSES.find((c) => c.id === cls)?.from ?? 0
}

/** Does the class race in `year`? */
export function classOut(cls: ClassId, year: number): boolean {
  return year >= classFrom(cls)
}
