/** The driver's debrief after a raid (1.58): how much of it to say. The sums are in `src/sim/debrief.ts`. */
export const DEBRIEF = {
  /** The costliest causes listed; the rest are only in the totals. */
  causes: 3,
  /** The ride gets a line only if it won or lost this much against a stock truck over the raid (s). */
  rideSeconds: 60,
} as const
