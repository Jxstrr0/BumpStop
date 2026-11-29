/**
 * Rivals you can see on stage (Kelbo picked it, 29 November 2026). Every
 * number for it lives here: how the sim finds where you meet a rival on the
 * road (`src/sim/encounters.ts`), and how the 3D shows it
 * (`src/render/trackView.ts`).
 *
 * The rivals never go through the ride sim (`src/sim/rivals.ts`): each one
 * has a time at each checkpoint and the finish, and maybe some trouble on
 * one leg. On the road they drive each leg at an even speed, and trouble is
 * a stop at a seeded place on its leg. Your truck's own clock along the
 * stage comes from the sim. Where the two cross, you caught them (or they
 * caught you).
 *
 * The 3D shows each meeting in the highlight clip nearest to where it
 * happened. A clip is only a few seconds long, so the show is squeezed to
 * fit: the truck you catch pulls over and lifts off to let you by, as
 * rally-raid drivers do when the truck behind sounds its horn. Only the show:
 * none of the `RIVAL_SHOW` numbers change a result. Their paint is their
 * livery (`rivalPaint` in `src/sim/livery.ts`).
 */

/** How the sim finds the meetings. */
export const ENCOUNTER = {
  /** A rival's trouble stop sits this far along its leg, somewhere between (share of the leg): never right at a checkpoint. */
  troubleSpot: [0.15, 0.85] as const,
  /** Look at the gap to every rival this often along your clock (s); a crossing is then found to the second. */
  step: 5,
  /** Gaps closer than this (m) count as level, not yet past: two trucks finishing together never "pass" on the line. */
  level: 1,
  /** Two trucks swapping places again within this long (s) are running together: only the first swap counts. */
  settle: 120,
} as const

/**
 * How a meeting plays in a clip, in metres along the road from your truck's
 * middle (+ is ahead) and metres to its right (the rivals always keep to the
 * right, away from the TV cameras on the left).
 */
export const RIVAL_SHOW = {
  /** You catch a truck: where it starts (ahead, in your line) and ends (behind you, pulled over). */
  catchFrom: 30,
  catchTo: -10,
  /** How far right it starts (m): a little off your line, so its dust is in your face. */
  catchLine: 0.7,
  /** It's pulled over this far right by the time you're this close (m). */
  pullOver: 0.25,
  pullOverBy: 14,
  /** A truck that catches you: from behind to ahead. */
  passedFrom: -18,
  passedTo: 26,
  /** A stopped truck stands this far right of the road's middle (m, past the gap between bodies) and leans a little into the ditch (rad). */
  stoppedOut: 0.6,
  stoppedLean: 0.05,
  /** ...and you come level with it this far into the clip (share of the clip). */
  stoppedAt: 0.55,
  /** A door rub: it doesn't pull over, and touches as you come level (a jolt this big, m and rad). */
  rubJolt: 0.12,
  rubRoll: 0.06,
  /** Space left between the two bodies when a truck pulls over to let you by (m). */
  gap: 0.5,
  /** Dust off the rival's wheels, as a share of your own truck's. A truck ahead throws a cloud you drive into. */
  dust: 1.4,
} as const
