/**
 * Where a rival truck stands in a highlight clip (rivals on stage, 29
 * November 2026), relative to your truck: metres ahead along the road (+)
 * or behind (−), and metres to the right of your truck's middle. Plain sums,
 * no three.js, so the tests can check them.
 *
 * A meeting is squeezed into a clip of a few seconds (`RIVAL_SHOW` in
 * `src/data/rivalShow.ts`):
 *
 * - **pass:** the truck ahead starts in front, a little off your line so its
 *   dust is in your face, then pulls over to the right and lifts off; you
 *   go by and it drops behind.
 * - **rub:** the same, but it won't move over enough: as you come level the
 *   doors touch, a jolt sideways and a roll, then you're through.
 * - **passedBy:** a quicker truck comes up behind in your dust, swings out
 *   to the right and goes by.
 * - **stopped:** a truck stopped with trouble stands at the roadside on the
 *   right, leaning into the ditch a little, and you drive past it.
 */
import { RIVAL_SHOW } from '../data/rivalShow'
import type { EncounterKind } from '../sim/encounters'

export interface RivalPlace {
  /** Metres ahead of your truck (−: behind), measured between their middles. */
  ahead: number
  /** Metres right of your truck's middle. */
  right: number
  /** Extra roll (rad, + is left side up): a lean into the ditch, or a door rub's jolt. */
  roll: number
}

const smooth = (u: number) => {
  const v = Math.min(1, Math.max(0, u))
  return v * v * (3 - 2 * v)
}

/** A bump that peaks at 1 when `x` is 0 and is gone by ±`w`. */
const bump = (x: number, w: number) => {
  const v = Math.max(0, 1 - Math.abs(x) / w)
  return v * v * (3 - 2 * v)
}

/**
 * The rival's place `u` of the way through the clip (0 to 1).
 * `width` is the two bodies' half-widths added together (m): how far apart
 * their middles are when the doors just touch. `length` is a truck's length (m).
 * `stoppedAhead` is how far ahead of your truck's start the stopped truck stands (m).
 */
export function rivalPlace(kind: EncounterKind, u: number, width: number, length: number, stoppedAhead = 0): RivalPlace {
  const S = RIVAL_SHOW
  const clear = width + S.gap
  switch (kind) {
    case 'pass':
    case 'rub': {
      const ahead = S.catchFrom + (S.catchTo - S.catchFrom) * smooth(u)
      // It moves over as you close in: by `pullOverBy` metres it's as far right as it'll go.
      const over = smooth((S.catchFrom - ahead) / Math.max(1, S.catchFrom - S.pullOverBy))
      if (kind === 'pass') return { ahead, right: S.catchLine + (clear + S.pullOver - S.catchLine) * over, roll: 0 }
      // A rub: it only moves over far enough to touch, and the doors meet as you come level.
      const touch = bump(ahead, length * 0.6)
      return { ahead, right: S.catchLine + (width - S.catchLine) * over + S.rubJolt * touch, roll: S.rubRoll * touch }
    }
    case 'passedBy': {
      const ahead = S.passedFrom + (S.passedTo - S.passedFrom) * smooth(u)
      const out = smooth((ahead - S.passedFrom) / Math.max(1, -S.passedFrom * 0.8))
      return { ahead, right: S.catchLine + (clear + S.pullOver - S.catchLine) * out, roll: 0 }
    }
    case 'stopped':
      return { ahead: stoppedAhead, right: width + S.stoppedOut, roll: S.stoppedLean }
  }
}
