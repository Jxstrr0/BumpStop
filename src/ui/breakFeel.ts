/**
 * The moment something lets go, or doesn't: a stamp over the 3D view, with a
 * shake and a flash. Looks only: it reads what happened and changes nothing.
 * With less motion asked for, the stamp just appears and goes.
 * The styles are in feel.css, the timings in FEEL (src/data/feel.ts).
 */
import { FEEL } from '../data/feel'
import { t, tf, type StringKey } from '../data/strings'
import type { BreakEvent } from '../sim/wear'
import { el } from './dom'

export function lessMotion(): boolean {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

/** Where on the truck it broke: "Rear left", or the part of the frame. */
export function breakPlace(b: BreakEvent): string {
  return b.corner >= 0 ? t(`cornerName.${b.corner}` as StringKey) : t(`zone.${b.zone ?? 'centre'}` as StringKey)
}

function stamp(host: HTMLElement, kind: 'broke' | 'lasted', big: string, small: string): HTMLElement {
  host.querySelector(':scope > .feel-stamp')?.remove()
  const box = el('div', `feel-stamp ${kind}`)
  // The report and the replay's caption say the same in words, so a screen reader doesn't need this too.
  box.setAttribute('aria-hidden', 'true')
  box.append(el('strong', '', big), el('span', '', small))
  host.append(box)
  window.setTimeout(() => box.remove(), FEEL.stampMs)
  return box
}

/** Something broke: the failure's name stamped over the view, and a jolt. `when` is "lap 3", or empty. */
export function breakMoment(host: HTMLElement, broken: BreakEvent, when = ''): void {
  const place = breakPlace(broken)
  stamp(host, 'broke', t(`fail.${broken.kind}` as StringKey), when ? tf('feel.where', { place, when }) : place)
  if (lessMotion()) return
  const flash = el('div', 'feel-flash')
  host.append(flash)
  window.setTimeout(() => flash.remove(), FEEL.flashMs)
  const canvas = host.querySelector('.rig-canvas')
  const s = FEEL.shakePx
  canvas?.animate(
    [0, s, -s * 0.8, s * 0.5, -s * 0.3, 0].map((x, i) => ({ transform: `translate(${x}px, ${i % 2 ? -x / 2 : x / 2}px)` })),
    { duration: FEEL.shakeMs, easing: 'ease-out' },
  )
}

/** The truck lasted the whole run. */
export function lastedMoment(host: HTMLElement, laps: number): void {
  stamp(host, 'lasted', t('feel.lasted'), tf('feel.allLaps', { laps: String(laps) }))
}
