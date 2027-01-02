// Adapted from Mainline src/ui/dom.ts (25 November 2026)
import { FEEL } from '../data/feel'

/** Make an element with a class and optional text. */
export function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = ''): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag)
  if (cls) node.className = cls
  if (text) node.textContent = text
  return node
}

const SVG_NS = 'http://www.w3.org/2000/svg'

/** Make an SVG element with attributes. */
export function svg<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attrs: Record<string, string | number> = {},
): SVGElementTagNameMap[K] {
  const node = document.createElementNS(SVG_NS, tag)
  for (const [name, value] of Object.entries(attrs)) node.setAttribute(name, String(value))
  return node
}

const formats: Record<number, Intl.NumberFormat> = {}
/** Numbers the Canadian way: 1,800 and 2.35. */
export function num(value: number, digits = 0): string {
  // One formatter for each number of decimals, kept: making one is slow, and a run writes over a dozen numbers a frame.
  const format = (formats[digits] ??= new Intl.NumberFormat('en-CA', { minimumFractionDigits: digits, maximumFractionDigits: digits }))
  return format.format(value)
}

/**
 * Make a fold-out section part of an accordion: opening it closes the other
 * sections with the same group name under the same parent, so only one is
 * open at a time. Phones with a recent browser do this natively through the
 * `name` attribute; the toggle listener does the same on older ones. When the
 * player taps a heading and a long section above it folds shut, the page is
 * scrolled back so the heading they tapped stays under their thumb.
 */
export function oneOpenAtATime(details: HTMLDetailsElement, group: string): void {
  details.setAttribute('name', group)
  let tappedAt: number | null = null
  details.addEventListener('click', (event) => {
    const summary = details.querySelector(':scope > summary')
    if (!details.open && summary && event.target instanceof Node && summary.contains(event.target)) {
      tappedAt = summary.getBoundingClientRect().top
    }
  })
  details.addEventListener('toggle', () => {
    if (!details.open) return
    for (const other of details.parentElement?.querySelectorAll<HTMLDetailsElement>(':scope > details[open]') ?? []) {
      if (other !== details && other.getAttribute('name') === group) other.open = false
    }
    const summary = details.querySelector(':scope > summary')
    if (tappedAt !== null && summary) {
      const moved = summary.getBoundingClientRect().top - tappedAt
      if (Math.abs(moved) > 1) window.scrollBy(0, moved)
    }
    tappedAt = null
  })
}

/** Set by the bottom tabs (`tabs.ts`): brings up the tab a node lives in. Does nothing until they're made. */
let showTabOf: (node: Element) => void = () => {}

export function setTabFinder(finder: (node: Element) => void): void {
  showTabOf = finder
}

/**
 * Take the player to a node anywhere in the game: switch to the tab it lives
 * in, then scroll it into view. Use it for jumps the player asked for (a
 * button that goes to another area); a screen scrolling within its own area
 * by itself keeps plain `scrollIntoView`, so a raid finishing in the
 * background never pulls the player off the tab they're on.
 */
export function reveal(node: Element, options: ScrollIntoViewOptions = {}): void {
  showTabOf(node)
  node.scrollIntoView(options)
}

/** Bring up the tab a node lives in, without scrolling. */
export function showTabFor(node: Element): void {
  showTabOf(node)
}

/**
 * Count the number shown in `node` from `from` up (or down) to `to` over a
 * moment, easing out, so a change of money is seen happening (polish pack,
 * 1 December 2026). Straight to the end for anyone who asks for less motion,
 * and it stops if the node leaves the page.
 */
export function countTo(node: HTMLElement, from: number, to: number, format: (n: number) => string, ms = 700): void {
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  if (reduced || from === to) {
    node.textContent = format(to)
    return
  }
  // Screen readers get the end figure straight away, not every step on the way.
  node.setAttribute('aria-label', format(to))
  const start = performance.now()
  const step = (now: number): void => {
    if (!node.isConnected) return
    const k = Math.min(1, (now - start) / ms)
    const eased = 1 - (1 - k) * (1 - k) * (1 - k)
    node.textContent = format(k >= 1 ? to : from + (to - from) * eased)
    if (k < 1) requestAnimationFrame(step)
    else node.removeAttribute('aria-label')
  }
  node.textContent = format(from)
  requestAnimationFrame(step)
}

/**
 * Take no taps on a node (or anything in it) for a moment. For a card that
 * has just come up where the thumb already is, or a button that now says
 * "Tap again": the second half of a double tap isn't an answer. It goes by
 * when the finger tapped, not when a busy phone got round to it.
 */
export function holdTaps(node: EventTarget): void {
  const until = performance.now() + FEEL.strayTapMs
  const stop = (e: Event): void => {
    if (e.timeStamp < until) {
      e.preventDefault()
      e.stopImmediatePropagation()
    } else node.removeEventListener('click', stop, true)
  }
  node.addEventListener('click', stop, true)
}

/** A button with its words and what a tap does. */
export function button(text: string, cls: string, onTap: () => void): HTMLButtonElement {
  const b = el('button', cls, text)
  b.type = 'button'
  b.addEventListener('click', onTap)
  return b
}
