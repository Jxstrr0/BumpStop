/**
 * Other highlighter colours, a Longlight Supporter thank-you (Kelbo picked
 * it, 8 December 2026). The pick is this phone's own (`bumpstop.highlighter`),
 * never in a save or a code. It only shows for a Supporter: everyone else
 * keeps the game's magenta, and so does a phone whose Supporter yes runs out
 * (the pick stays stored for when it comes back). The colours themselves are
 * at the top of `src/style.css` (`data-highlighter`).
 */
import { isSupporter, onSupporter } from '../persist/supporter'

export const HIGHLIGHTERS = ['magenta', 'yellow', 'green', 'lilac'] as const
export type Highlighter = (typeof HIGHLIGHTERS)[number]

const KEY = 'bumpstop.highlighter'

/** The stored pick (magenta if none, or anything odd). */
export function highlighter(): Highlighter {
  try {
    const v = localStorage.getItem(KEY)
    return HIGHLIGHTERS.includes(v as Highlighter) ? (v as Highlighter) : 'magenta'
  } catch {
    return 'magenta'
  }
}

/** Put the colour on the page: the pick for a Supporter, magenta for everyone else. */
export function applyHighlighter(): void {
  if (typeof document === 'undefined') return
  const pick = isSupporter() ? highlighter() : 'magenta'
  if (pick === 'magenta') delete document.documentElement.dataset.highlighter
  else document.documentElement.dataset.highlighter = pick
}

export function setHighlighter(h: Highlighter): void {
  try {
    if (h === 'magenta') localStorage.removeItem(KEY)
    else localStorage.setItem(KEY, h)
  } catch {
    /* storage full or blocked: the pick lasts this visit only */
  }
  applyHighlighter()
}

onSupporter(applyHighlighter)
