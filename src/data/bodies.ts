/**
 * The bodies each class has worn over the years (Kelbo picked the idea,
 * 21 December 2026): the raids run from 1985 to 2025, and trucks shouldn't
 * look the same all the way. Looks only: every body sits on the same frame,
 * wheels and suspension, and weighs and drives the same.
 *
 * A body is called by the year it arrived. The first one in each class is in
 * the truck's own model file; each newer one is a small file of its own
 * (`public/models/body-<class>-<year>.glb.gz`, `bodies` in
 * scripts/blender/make-trucks.py: keep the years in step).
 */
import type { ClassId } from './classes'

/** The year each body arrived, oldest first. */
export const BODY_YEARS: Readonly<Record<ClassId, readonly number[]>> = {
  light4x4: [1985, 1997, 2011],
  heavy: [1985, 1999, 2013],
  sxs: [2005, 2015],
}

/**
 * Works teams run the newest body there is. A privateer's truck is a few
 * years old, always fewer than this many, going by its race number.
 */
export const PRIVATEER_BODY_AGE = 10

/** A class's first body: the one in its truck model's own file. */
export function firstBody(cls: ClassId): number {
  return BODY_YEARS[cls][0]!
}

/** The newest body out in a year (the first one, before any is). */
export function newestBody(cls: ClassId, year: number): number {
  return BODY_YEARS[cls].filter((y) => y <= year).at(-1) ?? firstBody(cls)
}
