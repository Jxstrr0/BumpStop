/** Timings and sizes for the moments that matter (src/ui/breakFeel.ts). Looks and sound only: the sim never reads these. */
export const FEEL = {
  /** How long the stamp stays (matches the animation in feel.css). */
  stampMs: 1900,
  flashMs: 420,
  shakeMs: 460,
  shakePx: 9,
  /** The buttons wait this long after a run ends, so the break is seen before the way out. */
  holdMs: 1000,
  /** A corner this close to its red line or to breaking (1 = there) starts to pulse and gives a warning tick. */
  nearShare: 0.88,
  /** A button that has just come up under a thumb takes no tap for this long: a second tap was meant for what was there before. */
  strayTapMs: 500,
} as const

/** The coached first run (src/ui/firstRun.ts). */
export const FIRST_RUN = {
  /** Shocks for the first run, thin enough to give up early, and what to fit after. */
  weak: 'twinTube',
  strong: 'monotube',
  /** Give the 3D view this long to load before the run starts without it (ms). */
  waitMs: 9000,
} as const
