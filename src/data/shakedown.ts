/**
 * Shakedown, the daily (Kelbo, 24 December 2026): everyone gets the same badly
 * set up truck and the same rough road, and three runs to make it last. This
 * file holds the rules' numbers and the ways a truck can be set up wrong. The
 * days themselves are in `shakedownDays.ts`, found and checked by
 * `scripts/harness/shakedown.harness.ts`.
 */
import type { ClassId } from './classes'
import type { GroundId } from './ground'
import type { AxleSettings } from './kit'

export const SHAKEDOWN = {
  /** Day 1, as the phone's calendar writes it. */
  firstDay: '2026-12-24',
  /** Runs a day. */
  runs: 3,
  /** The road stops here if the truck is still going (laps). */
  maxLaps: 12,
  /** Added every lap (km/h). */
  speedStep: 5,
  /** The day's air (°C). */
  airTemp: 20,
  /** Gold: this share of the best distance the checking script found. */
  gold: 0.9,
  /** Silver: this share of the way from the truck as handed over to a gold run. */
  silver: 0.55,
  /** Bronze: this share of the same way. */
  bronze: 0.2,
} as const

/** A setting put wrong: `at` runs from 0 (the low end of what the parts allow) to 1 (the high end). */
export interface FaultPart {
  axle: 'front' | 'rear' | 'both'
  setting: keyof AxleSettings
  at: number
}

export const FAULTS = {
  shortStops: [{ axle: 'both', setting: 'bumpStop', at: 0 }],
  longStops: [{ axle: 'both', setting: 'bumpStop', at: 1 }],
  softFront: [{ axle: 'front', setting: 'springRate', at: 0 }],
  softRear: [{ axle: 'rear', setting: 'springRate', at: 0 }],
  stiffSprings: [{ axle: 'both', setting: 'springRate', at: 0.9 }],
  shortStraps: [{ axle: 'both', setting: 'droopLimit', at: 0 }],
  jackedUp: [{ axle: 'both', setting: 'preload', at: 1 }],
  softTires: [{ axle: 'both', setting: 'tirePressure', at: 0 }],
  softFrontTires: [{ axle: 'front', setting: 'tirePressure', at: 0.05 }],
  softRearTires: [{ axle: 'rear', setting: 'tirePressure', at: 0.05 }],
  hardTires: [{ axle: 'both', setting: 'tirePressure', at: 1 }],
  softDampers: [
    { axle: 'both', setting: 'compLow', at: 0 },
    { axle: 'both', setting: 'compHigh', at: 0 },
  ],
  firmDampers: [
    { axle: 'both', setting: 'compLow', at: 1 },
    { axle: 'both', setting: 'compHigh', at: 1 },
  ],
  slowRebound: [{ axle: 'both', setting: 'rebound', at: 1 }],
  fastRebound: [{ axle: 'both', setting: 'rebound', at: 0 }],
} as const satisfies Record<string, readonly FaultPart[]>

export type FaultId = keyof typeof FAULTS

/** One checked day. Distances are in metres. */
export interface ShakedownDay {
  cls: ClassId
  dampers: string
  tires: string
  faults: readonly FaultId[]
  /** The loop's pieces: ground, length (m) and the share of the lap speed driven there. */
  road: readonly (readonly [GroundId, number, number])[]
  /** The first lap's speed (km/h). */
  start: number
  seed: number
  /** How far the truck gets as handed over. */
  handed: number
  /** The best distance the checking script found with tuning alone. */
  best: number
}
