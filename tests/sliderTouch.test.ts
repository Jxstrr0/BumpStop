/** A finger on a slider (src/ui/sliderTouch.ts): scrolling past one never changes it. */
import { describe, expect, it } from 'vitest'
import { guardSliders } from '../src/ui/sliderTouch'

/** A page with one slider, and what a phone's browser sends while a finger is on it. */
function page() {
  const doc = new EventTarget()
  const heard: string[] = []
  const slider = { type: 'range', value: '32', isConnected: true, dispatchEvent: (e: Event) => fire(e) }
  const fire = (e: Event, more: object = {}) => {
    Object.defineProperty(e, 'target', { value: slider })
    Object.assign(e, more)
    let stopped = false
    e.stopImmediatePropagation = () => (stopped = true)
    doc.dispatchEvent(e)
    // The game's own listener sits on the slider, after the guard's.
    if (!stopped && (e.type === 'input' || e.type === 'change')) heard.push(`${e.type} ${slider.value}`)
    return true
  }
  guardSliders(doc as unknown as Document)
  const finger = (type: string, clientX: number, clientY: number, pointerType = 'touch') => fire(new Event(type), { isPrimary: true, pointerType, clientX, clientY })
  /** The browser moves the slider itself. */
  const moved = (value: string, type = 'input') => {
    slider.value = value
    fire(new Event(type))
  }
  return { slider, heard, finger, moved, lift: () => fire(new Event('touchend')) }
}

describe('a finger on a slider', () => {
  it('scrolling the page from it leaves it alone', async () => {
    const p = page()
    p.finger('pointerdown', 200, 300)
    p.moved('43')
    p.finger('pointermove', 201, 280)
    p.moved('44')
    p.finger('pointercancel', 201, 270)
    p.lift()
    p.moved('44', 'change')
    await new Promise((r) => setTimeout(r, 5))
    expect(p.slider.value).toBe('32')
    expect(p.heard).toEqual([])
  })

  it('a sideways drag moves it as before', async () => {
    const p = page()
    p.finger('pointerdown', 200, 300)
    p.moved('43')
    p.finger('pointermove', 220, 302)
    p.moved('45')
    p.finger('pointerup', 230, 302)
    p.lift()
    await new Promise((r) => setTimeout(r, 5))
    expect(p.slider.value).toBe('45')
    expect(p.heard).toEqual(['input 43', 'input 45', 'change 45'])
  })

  it('a tap sets it when the finger lifts', async () => {
    const p = page()
    p.finger('pointerdown', 200, 300)
    p.moved('43')
    expect(p.heard).toEqual([])
    p.finger('pointerup', 200, 300)
    p.lift()
    await new Promise((r) => setTimeout(r, 5))
    expect(p.heard).toEqual(['input 43', 'change 43'])
  })

  it('the mouse and the keys work as they always did', () => {
    const p = page()
    p.finger('pointerdown', 200, 300, 'mouse')
    p.moved('50')
    expect(p.heard).toEqual(['input 50'])
  })
})
