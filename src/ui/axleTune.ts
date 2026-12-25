/**
 * One axle's tuning sliders, for the build screen and the daily: springs,
 * stops, straps and tires on every truck, damper clicks and bar positions
 * only where its parts have them. Every slider writes to the build store.
 */
import { SETTING_INFO } from '../data/info'
import { KITS, TUNE, type AxleSettings } from '../data/kit'
import { t, tf, type StringKey } from '../data/strings'
import { minPressure, partIn, type CornerGeometry } from '../sim/build'
import { withSetting, writeLinkAxles, type BuildStore, type End } from './buildStore'
import { el, num, oneOpenAtATime } from './dom'
import { infoButton, type ShowTerm } from './info'

/** One slider: its setting, label, range in screen units, and how to show its value. */
interface Slider {
  key: keyof AxleSettings
  label: StringKey
  min: number
  max: number
  step: number
  /** SI (or clicks) to screen units. */
  show: (v: number) => number
  /** Screen units back to SI. */
  store: (v: number) => number
  /** The value as words, e.g. "32 N/mm" or "+2 firmer". */
  text: (v: number, corner: CornerGeometry) => string
}

const toMm = (m: number) => m * 1000
const fromMm = (v: number) => v / 1000
const same = (v: number) => v

function clicksText(v: number): string {
  if (v === 0) return t('build.middle')
  return v > 0 ? tf('build.firmer', { n: `+${v}` }) : tf('build.softer', { n: `−${-v}` })
}

/** The sliders this build has for one axle: damper adjusters and bar positions only where the parts have them. */
function slidersFor(store: BuildStore): Slider[] {
  const b = store.build()
  const r = KITS[b.cls].ranges
  const clicks = partIn(b, 'dampers').clicks
  const out: Slider[] = [
    { key: 'springRate', label: 'build.springRate', min: r.springRate.min / 1000, max: r.springRate.max / 1000, step: r.springRate.step / 1000,
      show: (v) => v / 1000, store: (v) => v * 1000, text: (v) => `${num(v / 1000, r.springRate.step < 1000 ? 1 : 0)} ${t('unit.nmm')}` },
    { key: 'preload', label: 'build.preload', min: toMm(r.preload.min), max: toMm(r.preload.max), step: toMm(r.preload.step),
      show: toMm, store: fromMm, text: (v) => `${num(toMm(v))} ${t('unit.mm')}` },
    { key: 'bumpStop', label: 'build.bumpStop', min: toMm(r.bumpStop.min), max: toMm(r.bumpStop.max), step: toMm(r.bumpStop.step),
      show: toMm, store: fromMm, text: (v) => `${num(toMm(v))} ${t('unit.mm')}` },
    { key: 'droopLimit', label: 'build.droopLimit', min: toMm(r.droopLimit.min), max: toMm(r.droopLimit.max), step: toMm(r.droopLimit.step),
      show: toMm, store: fromMm,
      text: (v, c) => (v >= c.sag ? tf('build.slack', { mm: num(toMm(v)) }) : `${num(toMm(v))} ${t('unit.mm')}`) },
    { key: 'tirePressure', label: 'build.tirePressure', min: minPressure(b) / 1000, max: r.tirePressure.max / 1000, step: r.tirePressure.step / 1000,
      show: (v) => v / 1000, store: (v) => v * 1000, text: (v) => `${num(v / 1000)} ${t('unit.kpa')}` },
  ]
  for (const key of ['compLow', 'compHigh', 'rebound'] as const) {
    const n = clicks[key]
    if (n > 0) out.push({ key, label: `build.${key}`, min: -n, max: n, step: 1, show: same, store: same, text: clicksText })
  }
  if (partIn(b, 'antiRoll').adjustable) {
    const n = TUNE.antiRollPositions
    out.push({ key: 'antiRoll', label: 'build.antiRoll', min: -n, max: n, step: 1, show: same, store: same, text: clicksText })
  }
  return out
}

export interface AxleTune {
  element: HTMLDetailsElement
  /** Show what the store holds now, without rebuilding, so a slider being dragged keeps its place. */
  update(): void
}

export interface AxleTuneOptions {
  open: boolean
  /** Front and rear move together. */
  linked: boolean
  /** The set of folds that open one at a time. */
  group: string
  /** Starts every slider's id (`tune-front-springRate`), so two screens never share one. */
  prefix: string
  showTerm?: ShowTerm
}

export function axleTune(store: BuildStore, end: End, o: AxleTuneOptions): AxleTune {
  const details = el('details', 'axle')
  details.dataset.end = end
  details.open = o.open
  oneOpenAtATime(details, o.group)
  const head = el('summary', '', t(end === 'front' ? 'build.front' : 'build.rear'))
  // A tag on each axle while they're linked, so it's clear the other end moves too.
  if (o.linked) head.append(' ', el('span', 'chip link-chip', t('build.linkedChip')))
  const geometry = el('p', 'small geometry')
  details.append(head, geometry)
  const sliders = slidersFor(store)
  const rows = sliders.map((slider) => {
    const id = `${o.prefix}-${end}-${slider.key}`
    const row = el('div', 'setting')
    const label = el('label', 'setting-label', t(slider.label))
    label.htmlFor = id
    // The label and its "i" share the first cell; the note opens under the slider.
    const info = infoButton(t(slider.label), SETTING_INFO[slider.key], o.showTerm)
    const rowHead = el('span', 'setting-head')
    rowHead.append(label, info.button)
    const out = el('output', 'setting-value')
    out.htmlFor.add(id)
    const input = el('input')
    input.type = 'range'
    input.id = id
    input.min = String(slider.min)
    input.max = String(slider.max)
    input.step = String(slider.step)
    input.value = String(slider.show(store.build()[end][slider.key]))
    input.addEventListener('input', () => {
      store.setBuild(withSetting(store.build(), end, slider.key, slider.store(Number(input.value)), o.linked), 'setting')
    })
    row.append(rowHead, out, input, info.note)
    details.append(row)
    return { slider, out, input }
  })
  if (!sliders.some((s) => s.key === 'rebound')) details.append(el('p', 'small', t('build.noAdjusters')))

  function update(): void {
    const set = store.build()[end]
    const c = store.truck()[end]
    for (const { slider, out, input } of rows) {
      out.textContent = slider.text(set[slider.key], c)
      // With the axles linked, the other axle's slider follows the one being dragged.
      // (The one under the thumb is left alone so it doesn't jump.)
      if (input !== document.activeElement) input.value = String(slider.show(set[slider.key]))
    }
    geometry.textContent = tf('build.geometry', {
      sag: num(toMm(c.sag)),
      travel: num(toMm(c.travel)),
      bump: num(toMm(c.bumpTravel)),
      droop: num(toMm(c.droopTravel)),
    })
  }
  return { element: details, update }
}

/** The "Link front and rear" tick box, with a line saying what it does right now. Remembered on this phone. */
export function linkAxles(linked: boolean, prefix: string, onChange: (linked: boolean) => void): HTMLElement {
  const wrap = el('div', 'link-axles')
  const label = el('label', 'link-label')
  const tick = el('input')
  tick.type = 'checkbox'
  tick.id = `${prefix}-link`
  tick.checked = linked
  tick.addEventListener('change', () => {
    writeLinkAxles(tick.checked)
    // Nothing changes on the truck: unlinking keeps every value, so the ends can be tuned apart again.
    onChange(tick.checked)
  })
  label.append(tick, ' ', t('build.link'))
  wrap.append(label, el('p', 'small', t(linked ? 'build.linkOn' : 'build.linkOff')))
  return wrap
}
