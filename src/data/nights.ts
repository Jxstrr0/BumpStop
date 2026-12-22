/**
 * What a night's work costs (fresh idea 6, Kelbo picked it, 22 December 2026).
 * Until then an hour with nothing broken was free, so on the first nights of a
 * raid the crew simply did everything. Now the driver sleeps beside the truck:
 * the longer the crew works, the slower the driver is tomorrow. How the numbers
 * were picked is in `docs/RAIDS.md`. The maths is in `src/sim/nights.ts`.
 */
export const NIGHTS = {
  /** Work this share of the night's hours and tomorrow is an ordinary day. The privateers and the bots usually do about this much. */
  even: 0.75,
  /** From no work at all to every hour of it, tomorrow's driving takes this much longer (share). */
  swing: 0.05,
  /** The crew can work past its hours by this share of them... */
  late: 0.25,
  /** ...but each of those hours costs this many times as much sleep. */
  lateCost: 4,
  /** Under this much either way (share of the day's time) the driver is neither rested nor tired. */
  tell: 0.004,
  /**
   * How many times the crew goes over tomorrow's stage to guess what gives
   * trouble. From a part going in `likely` of them it's a good chance (about
   * half did in test raids), below that a small one. Parts it says nothing
   * about still broke now and then: about 1 in 50.
   */
  dryRuns: 4,
  likely: 2,
} as const
