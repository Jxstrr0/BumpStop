// Adapted from BurnRate src/app/slider.js (26 December 2026)
/**
 * A finger on a slider. A phone browser moves a slider the moment a finger
 * lands on it, so scrolling the page from a slider used to change the truck.
 * Here every slider in the game waits to see what the finger does:
 *
 *   up or down   the page scrolls and the slider stays where it was
 *   sideways     the slider follows the finger, as before
 *   a tap        sets the slider when the finger lifts
 *
 * The mouse and the keyboard never come through here. The browser is told
 * the same thing by `touch-action` in style.css. One set of listeners on the
 * whole page, so a new `input type="range"` is covered by itself.
 */

/** Pixels a finger may wander and still be a tap. */
const SLOP = 6

/** One touch: the slider, where it began, the value before it and the one the browser wants. */
interface Touch {
  el: HTMLInputElement
  x: number
  y: number
  was: string
  want: string
  what: 'wait' | 'drag' | 'scroll'
  /** The browser has sent its own "change" for this drag. */
  changed: boolean
}

export function guardSliders(doc: Document = document): void {
  let touch: Touch | null = null

  const send = (el: HTMLInputElement, type: 'input' | 'change') => el.dispatchEvent(new Event(type, { bubbles: true }))
  /** It's meant for the slider: take the value the finger is on. */
  const take = (g: Touch) => {
    g.what = 'drag'
    g.el.value = g.want
    send(g.el, 'input')
  }

  doc.addEventListener('pointerdown', (e) => {
    if (!e.isPrimary) return
    const el = e.target as HTMLInputElement
    touch = e.pointerType === 'touch' && el.type === 'range' ? { el, x: e.clientX, y: e.clientY, was: el.value, want: el.value, what: 'wait', changed: false } : null
  }, true)
  doc.addEventListener('pointermove', (e) => {
    if (!touch || touch.what !== 'wait' || !e.isPrimary) return
    const dx = Math.abs(e.clientX - touch.x)
    const dy = Math.abs(e.clientY - touch.y)
    if (Math.max(dx, dy) < SLOP) return
    if (dx > dy) take(touch)
    else touch.what = 'scroll'
  }, true)
  doc.addEventListener('pointerup', (e) => {
    if (touch && e.isPrimary && touch.what === 'wait' && touch.want !== touch.was) take(touch)
  }, true)
  // The browser took the finger to scroll.
  doc.addEventListener('pointercancel', (e) => {
    if (touch && e.isPrimary && touch.what === 'wait') touch.what = 'scroll'
  }, true)
  // The browser sends its own last "change" just after the finger lifts, so the touch is forgotten a moment later.
  for (const type of ['touchend', 'touchcancel'] as const) {
    doc.addEventListener(type, () => {
      const g = touch
      if (!g) return
      setTimeout(() => {
        if (touch !== g) return
        touch = null
        if (g.what === 'drag' && !g.changed && g.el.isConnected) send(g.el, 'change')
      })
    }, true)
  }
  for (const type of ['input', 'change'] as const) {
    doc.addEventListener(type, (e) => {
      if (!touch || e.target !== touch.el) return
      if (touch.what === 'drag') {
        if (type === 'change') touch.changed = true
        return
      }
      if (type === 'input' && touch.what === 'wait') touch.want = touch.el.value
      touch.el.value = touch.was
      e.stopImmediatePropagation()
    }, true)
  }
}
