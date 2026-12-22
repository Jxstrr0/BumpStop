/**
 * Good suspension is faster (Kelbo, 22 December 2026). Until 1.54 a truck's
 * springs, dampers and tires only decided whether it broke: the driver took
 * every road at the class's Steady speed however the truck rode. Now the
 * driver goes as fast as the truck lets them. `src/sim/rideFeel.ts` drives a
 * short piece of each ground with the ride sim and measures two things
 * against the class's stock truck on the same road at the same speed:
 *
 * - **the shake:** how hard the body is thrown about (heave, pitch, roll);
 * - **the grip:** how far the tires' push on the road drops as they skip.
 *
 * Shake less and grip more, and the driver goes faster; worse, and they back
 * off. The stock truck is exactly 1. How it was tuned: `docs/RAIDS.md`.
 */
import type { RaidGround } from './raids'

export const RIDE_FEEL = {
  /** The stretch driven to feel each ground out (m). Ground that's left out drives the same whatever the truck: lake ice is as smooth as it gets, and grip is all that counts there. */
  length: {
    graded: 300, washboard: 200, rough: 250, whoops: 300, rocks: 250, jumps: 500, iceHeaves: 300, snow: 300,
  } as Readonly<Partial<Record<RaidGround, number>>>,
  /** The road it's felt out on: the same every time, so only the truck changes the answer. */
  seed: 1207,
  /** Oil temperature it's felt at (°C): dampers worked warm in summer, still thick with cold in winter. */
  oilC: { summer: 72, winter: 0 },
  /** Outside air (°C). */
  airC: { summer: 20, winter: -20 },
  /** The shake counts heave and pitch in full, and this share of roll (the crew sit near the middle). */
  rollShare: 0.5,
  /** How strongly the speed follows the ride: speed = ride score to minus this. */
  exponent: 0.5,
  /** The least and the most it can change the speed. */
  limits: [0.82, 1.12] as const,
  /** Answers remembered (one per truck and ground), so the same truck isn't driven twice (`rideFeel.ts`). */
  remember: 400,
  /** Within this much of the stock truck's speed, the screens just say it rides like stock. */
  likeStock: 0.01,
} as const
