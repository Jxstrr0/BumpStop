/**
 * `?fps=1` in the address: the 3D's frame rate and graphics tier in the top
 * left corner while it moves, for checking how the game runs on a phone.
 * `main.ts` fetches this file only then. It counts frames a view draws
 * anyway (`src/render/tiers.ts`), so it never wakes one that rests; a moment
 * after the last one the number goes.
 */
import { t, tf, type StringKey } from '../data/strings'
import { currentTier, eachSecond } from '../render/tiers'
import { el, num } from './dom'

export function showFps(): void {
  const box = el('div', 'fps-number')
  box.setAttribute('aria-hidden', 'true')
  box.hidden = true
  document.body.append(box)
  let gone = 0
  eachSecond((fps) => {
    box.textContent = tf('graphics.fps', { fps: num(fps), tier: t(`graphics.${currentTier()}` as StringKey) })
    box.hidden = false
    window.clearTimeout(gone)
    gone = window.setTimeout(() => (box.hidden = true), 2500)
  })
}
