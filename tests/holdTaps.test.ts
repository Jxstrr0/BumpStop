/** A button or card that has just come up takes no taps for a moment (`holdTaps`, src/ui/dom.ts). */
import { afterEach, expect, it, vi } from 'vitest'
import { FEEL } from '../src/data/feel'
import { holdTaps } from '../src/ui/dom'

afterEach(() => {
  vi.useRealTimers()
})

it('the second half of a double tap is not an answer', () => {
  vi.useFakeTimers({ toFake: ['performance'] })
  const card = new EventTarget()
  let taps = 0
  holdTaps(card)
  card.addEventListener('click', () => taps++)
  vi.advanceTimersByTime(FEEL.strayTapMs - 1)
  card.dispatchEvent(new Event('click', { cancelable: true }))
  expect(taps).toBe(0)
  vi.advanceTimersByTime(1)
  card.dispatchEvent(new Event('click'))
  card.dispatchEvent(new Event('click'))
  expect(taps).toBe(2)
})
