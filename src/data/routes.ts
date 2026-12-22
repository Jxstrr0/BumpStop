/**
 * How far a raid's route moves from one year to the next (fresh idea 5, Kelbo
 * picked it, 22 December 2026). Until then the roads got a new seed each year
 * but the stages, their order and their ground never changed, so one truck
 * could answer the same raid for 40 years. `src/sim/routes.ts` draws the route.
 */
import type { RaidGround } from './raids'

export const ROUTES = {
  /** Stages swapped for another kind: this share of the raid's stages, and at least one. */
  swap: 0.25,
  /** One rough ground gets this many times its usual distance, and another only this much. The smooth road between makes up the difference. */
  more: 1.6,
  less: 0.6,
  /** The least smooth road left between two rough pieces (km). */
  smooth: 4,
  /** The career's route card only mentions a ground that changed by this much since last year (km). */
  tell: 4,
} as const

/** The rough ground a season's organizers can add or leave out. */
export const ROUTE_GROUNDS = {
  summer: ['washboard', 'rough', 'rocks', 'jumps', 'whoops'],
  winter: ['iceHeaves', 'ice', 'rocks'],
} as const satisfies Record<string, readonly RaidGround[]>
