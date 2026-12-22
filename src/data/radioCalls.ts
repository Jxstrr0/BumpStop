/**
 * Decisions on the radio (Kelbo picked it, 22 December 2026): between the
 * checkpoints the co-driver sometimes asks what to do. He knows the truck
 * and what's coming; you decide. Words only, with no recorded voice. When he
 * asks and what each answer does: `src/sim/radioCalls.ts`.
 *
 * Every answer is worth picking some of the time. A stop on your say is
 * quicker than the one a break forces (nothing's bent, nothing's stuck), but
 * the break might never have come. Easing off or pushing is for one piece of
 * ground, where a checkpoint's pace call is for a third of the day.
 */
export const RADIO_CALLS = {
  /** At most this many a stage, and never two in one leg. */
  perStage: 2,
  /** Not worth asking about a shorter piece of ground than this (m). */
  least: 3000,
  hot: {
    /** Driving on with the shocks cooked instead of letting them cool: this much of their oil's life, gone. */
    cooked: 0.15,
    /** And first the truck crawls while the oil stops boiling (s). */
    crawl: 3 * 60,
  },
  worn: {
    /** He speaks up about a part this worn, with a spare for it on board and rough ground ahead. */
    from: 0.65,
    /** Changing it before it breaks takes this share of the time it would after. */
    work: 0.6,
  },
  rough: {
    /** The chance he asks about a rough piece, given that sending it puts something at stake: */
    chance: 0.6,
    /** the shocks past Normal, this much of the worst part's life, or this much chance of a rock underneath or getting stuck. */
    wear: 0.05,
    trouble: 0.1,
  },
} as const
