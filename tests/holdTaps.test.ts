/** A button or card that has just come up takes no taps for a moment (`holdTaps`, src/ui/dom.ts). */
import { afterEach, expect, it, vi } from 'vitest'
import { FEEL } from '../src/data/feel'
import { holdTaps } from '../src/ui/dom'

afterEach(() => {
  vi.useRealTimers()
})

/** A tap made at `at` on the page's clock, however late the page hears of it. */
function tap(at: number): Event {
  const e = new Event('click', { cancelable: true })
  Object.defineProperty(e, 'timeStamp', { value: at })
  return e
}

it('the second half of a double tap is not an answer', () => {
  vi.useFakeTimers({ toFake: ['performance'] })
  const card = new EventTarget()
  let taps = 0
  holdTaps(card)
  card.addEventListener('click', () => taps++)
  const up = performance.now()
  card.dispatchEvent(tap(up + FEEL.strayTapMs - 1))
  // A phone too busy to say so until a second later.
  vi.advanceTimersByTime(1000)
  card.dispatchEvent(tap(up + 200))
  expect(taps).toBe(0)
  card.dispatchEvent(tap(up + FEEL.strayTapMs))
  card.dispatchEvent(tap(up + 900))
  expect(taps).toBe(2)
})
