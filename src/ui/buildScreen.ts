/**
 * The build screen (plan PR 3): pick the class, a part for every slot, and
 * tune each axle, with the weight and the money always in sight at the top.
 *
 * Every part and setting change goes through the build store, so the ride
 * sim and break test below drive the truck on the bench. The numbers come
 * from `src/sim/build.ts`; this file only shows them.
 */
import { CLASSES } from '../data/classes'
import { SLOT_INFO } from '../data/info'
import { SLOTS, type Part, type SlotId } from '../data/parts'
import { t, tf, type StringKey } from '../data/strings'
import { arePartsUnlocked, changeCost, checkBuild, partIn, partOnSale, partsFor, type BuildProblem } from '../sim/build'
import { FIRST_YEAR, LAST_YEAR, readLinkAxles, type BuildStore, type End } from './buildStore'
import { shareBuildBlock } from './saves'
import { liveryBlock } from './livery'
import { truckCardBlock } from './truckCard'
import { el, num, oneOpenAtATime } from './dom'
import { DEV_EVENT } from './events'
import { infoButton, type ShowTerm } from './info'
import { axleTune, linkAxles, type AxleTune } from './axleTune'
import { loadBlock, type LoadBlock } from './loadBlock'
import { truckView } from './truckView'

function problemText(p: BuildProblem, store: BuildStore): string {
  switch (p.kind) {
    case 'tooHeavy':
      return tf('build.tooHeavyText', { by: num(p.by), limit: num(p.limit) })
    case 'tooLight':
      return tf('build.tooLightText', { by: num(p.by), limit: num(p.limit) })
    case 'overBudget':
      return tf('build.overBudgetText', { by: num(p.by), budget: num(p.budget) })
    case 'notYet': {
      const part = partIn(store.build(), p.slot)
      return tf('build.notYetText', { part: t(part.name), year: String(p.year) })
    }
  }
}

/** "+12 kg · −3,500 cr." against the part fitted now. */
function deltaText(part: Part, current: Part, store: BuildStore, onShelf = false): string {
  const cls = store.cls()
  const sign = (v: number) => (v > 0 ? `+${num(v)}` : v < 0 ? `−${num(-v)}` : '±0')
  const dm = (part.mass[cls] as number) - (current.mass[cls] as number)
  // A part from the career's shelf is already paid for.
  if (onShelf) return tf('build.deltaShelf', { mass: sign(dm) })
  // The career's own truck (after 1.39, with the shelf): the part on the truck now is free, and a new one costs
  // its whole price (less any works discount), as the bill does. The old part goes on the shelf, not back to the
  // shop, so a difference in price was the wrong number (playtest of 1 Dec 2026, finding 47).
  const owned = store.rules().owned
  if (owned?.shelf) {
    if (owned.build.parts[part.slot] === part.id) return tf('build.deltaShelf', { mass: sign(dm) })
    return tf('build.deltaBuy', { mass: sign(dm), cost: num(Math.round((part.cost[cls] as number) * (1 - owned.discount))) })
  }
  const dc = (part.cost[cls] as number) - (current.cost[cls] as number)
  return tf('build.delta', { mass: sign(dm), cost: sign(dc) })
}

/** `showTerm` opens the help's glossary at a word, for the "i" notes' "More in the help". */
export function buildPanel(store: BuildStore, showTerm?: ShowTerm): HTMLElement {
  const box = el('section', 'panel build')
  box.append(el('h2', '', t('build.title')), el('p', 'lead', t('build.lead')))

  // Class buttons.
  const classRow = el('div', 'btn-row')
  const classButtons = CLASSES.map((c) => {
    const b = el('button', 'btn', t(c.name))
    b.type = 'button'
    b.addEventListener('click', () => store.setClass(c.id))
    classRow.append(b)
    return { id: c.id, b }
  })
  const blurb = el('p', 'small class-blurb')

  // The year.
  const yearRow = el('div', 'year-row')
  const yearLabel = el('label', 'setting-label', t('build.year'))
  const yearInput = el('input')
  yearInput.type = 'range'
  yearInput.id = 'build-year'
  yearLabel.htmlFor = yearInput.id
  yearInput.min = String(FIRST_YEAR)
  yearInput.max = String(LAST_YEAR)
  yearInput.step = '1'
  const yearOut = el('output', 'setting-value')
  yearOut.htmlFor.add(yearInput.id)
  yearInput.addEventListener('input', () => {
    yearOut.textContent = yearInput.value
  })
  yearInput.addEventListener('change', () => store.setYear(Number(yearInput.value)))
  yearRow.append(yearLabel, yearOut, yearInput)

  // The summary bar: weight and money, always in sight.
  const summary = el('div', 'build-summary')
  summary.setAttribute('aria-live', 'polite')
  const weightLine = el('p', 'sum-line')
  const weightBar = el('div', 'sum-bar')
  const weightWindow = el('div', 'sum-window')
  const weightMark = el('div', 'sum-mark')
  weightBar.append(weightWindow, weightMark)
  const moneyLine = el('p', 'sum-line')
  const moneyBar = el('div', 'sum-bar')
  const moneyFill = el('div', 'sum-fill')
  moneyBar.append(moneyFill)
  const problems = el('ul', 'problems')
  // The career's note under the money (plan PR 9): e.g. what the changes cost, and "Buy these parts".
  const benchNote = el('div', 'bench-note')
  // Weight and money each get a box, so a short (landscape) screen can set them side by side.
  const weightBox = el('div', 'sum-weight')
  weightBox.append(weightLine, weightBar)
  const moneyBox = el('div', 'sum-money')
  moneyBox.append(moneyLine, moneyBar)
  summary.append(weightBox, moneyBox, problems, benchNote)
  const benchLabel = el('p', 'bench-label')

  const partsHolder = el('div', 'slots')
  const tuneHolder = el('div', 'tune')
  const reset = el('button', 'btn', t('build.reset'))
  reset.type = 'button'
  reset.addEventListener('click', () => store.resetClass())

  // "Link front and rear": one slider sets both axles. Remembered on this phone.
  let linked = readLinkAxles()

  // Pieces that refresh() updates without rebuilding, so a slider being dragged keeps its place.
  let axles: AxleTune[] = []
  let load: LoadBlock | null = null

  function refresh(): void {
    const b = store.build()
    const truck = store.truck()
    const cls = CLASSES.find((c) => c.id === b.cls)!
    const rules = store.rules()
    const found = checkBuild(b, rules)

    // Weight: the window shaded on a bar from 10% under to 10% over, with a mark for the truck.
    const lo = cls.minMass * 0.9
    const hi = cls.maxMass * 1.1
    const pct = (m: number) => Math.min(100, Math.max(0, ((m - lo) / (hi - lo)) * 100))
    weightWindow.style.left = `${pct(cls.minMass)}%`
    weightWindow.style.width = `${pct(cls.maxMass) - pct(cls.minMass)}%`
    weightMark.style.left = `${pct(truck.mass)}%`
    const heavy = found.some((p) => p.kind === 'tooHeavy')
    const light = found.some((p) => p.kind === 'tooLight')
    const wBand = heavy || light ? 'hot' : 'cool'
    weightMark.className = `sum-mark ${wBand}`
    weightLine.replaceChildren(
      el('span', 'label', t('build.weight')),
      ` ${num(truck.mass)} kg `,
      el('span', 'small sum-range', tf('build.window', { min: num(cls.minMass), max: num(cls.maxMass) })),
      ' ',
      el('span', `chip ${wBand}`, t(heavy ? 'build.tooHeavy' : light ? 'build.tooLight' : 'build.inWindow')),
    )

    const budget = rules.budget
    // Your own truck (career): only the changes cost money, against what's in the bank.
    const spend = rules.owned ? changeCost(rules.owned.build, b, rules.owned.resale, rules.owned.discount, rules.owned.shelf) : truck.cost
    const over = found.some((p) => p.kind === 'overBudget')
    moneyFill.style.width = `${budget > 0 ? Math.min(100, Math.max(0, (spend / budget) * 100)) : spend > 0 ? 100 : 0}%`
    moneyFill.className = `sum-fill ${over ? 'hot' : 'cool'}`
    moneyLine.replaceChildren(
      el('span', 'label', t(rules.owned ? 'build.changes' : 'build.budget')),
      ` ${rules.owned
        ? tf(spend < 0 ? 'build.refund' : 'build.spend', { n: num(Math.abs(spend)), total: num(budget) })
        : tf('build.of', { n: num(truck.cost), total: num(budget) })} `,
      el('span', `chip ${over ? 'hot' : 'cool'}`, t(over ? 'build.overBudget' : 'build.inBudget')),
    )
    const note = store.bench()?.note?.(b) ?? null
    benchNote.replaceChildren()
    if (note) {
      benchNote.append(el('p', 'small', note.text))
      if (note.button) {
        const action = el('button', 'btn start-btn', note.button.text)
        action.type = 'button'
        action.addEventListener('click', note.button.run)
        benchNote.append(action)
      }
    }

    problems.replaceChildren()
    for (const p of found) problems.append(el('li', '', problemText(p, store)))
    if (found.length === 0) problems.append(el('li', 'ok', t('build.ready')))

    for (const a of axles) a.update()
    load?.update()
  }

  function slotBlock(slot: SlotId, open: boolean): HTMLElement {
    const b = store.build()
    const current = partIn(b, slot)
    const details = el('details', 'slot')
    details.dataset.slot = slot
    details.open = open
    oneOpenAtATime(details, 'build-parts')
    const head = el('summary')
    const slotName = t(`slot.${slot}` as StringKey)
    // The "i" sits beside the slot's name; its note opens at the top of the choices.
    const info = infoButton(slotName, SLOT_INFO[slot], showTerm)
    const name = el('span', 'slot-name', slotName)
    name.append(info.button)
    head.append(
      name,
      el('span', 'slot-part', t(current.name)),
      el('span', 'slot-numbers', tf('build.partNumbers', { mass: num(current.mass[b.cls] as number), cost: num(current.cost[b.cls] as number) })),
    )
    const field = el('fieldset', 'options')
    field.append(el('legend', 'visually-hidden', t(`slot.${slot}` as StringKey)))
    for (const part of partsFor(b.cls, slot)) {
      const id = `part-${slot}-${part.id}`
      const label = el('label', 'option')
      label.htmlFor = id
      const radio = el('input')
      radio.type = 'radio'
      radio.name = `slot-${slot}`
      radio.id = id
      radio.value = part.id
      radio.checked = part.id === current.id
      // The career's parts shelf: parts the garage owns already go back on free, whatever the year.
      const onShelf = store.bench()?.kind === 'own' && (store.rules().owned?.shelf?.includes(part.id) ?? false)
      const notYet = !partOnSale(part, store.year()) && !onShelf
      radio.disabled = notYet && part.id !== current.id
      radio.addEventListener('change', () => {
        if (!radio.checked) return
        const now = store.build()
        store.setBuild({ ...now, parts: { ...now.parts, [slot]: part.id } }, 'part')
      })
      const words = el('span', 'option-words')
      words.append(el('strong', '', t(part.name)), el('span', 'option-text', t(part.text)))
      const meta = el('span', 'option-meta', notYet ? tf('build.from', { year: String(part.year) }) : deltaText(part, current, store, onShelf))
      if (onShelf) meta.prepend(el('span', 'chip cool shelf-chip', t('build.onShelf')), ' ')
      label.append(radio, words, meta)
      field.append(label)
    }
    details.append(head, info.note, field)
    return details
  }

  /** Rebuild the class, part and tune sections, keeping open sections open and focus where it was. */
  function render(): void {
    const b = store.build()
    const bench = store.bench()
    for (const { id, b: button } of classButtons) {
      button.setAttribute('aria-pressed', String(id === b.cls))
      // The career locks the class to the truck on the bench.
      button.disabled = !!bench?.cls && bench.cls !== id
    }
    const cls = CLASSES.find((c) => c.id === b.cls)!
    blurb.textContent = t(cls.blurb)
    // The slider starts at the class's first year (side-by-sides from 2005).
    yearInput.min = String(cls.from)
    yearInput.value = String(store.year())
    yearOut.textContent = String(store.year())
    yearInput.disabled = bench !== null
    yearNote.textContent = t(bench ? 'build.yearCareer' : 'build.yearNote')
    benchLabel.textContent = bench?.label ?? ''
    benchLabel.hidden = !bench
    devBanner.hidden = !arePartsUnlocked()

    const openSlots = new Set([...partsHolder.querySelectorAll<HTMLDetailsElement>('details[open]')].map((d) => d.dataset.slot))
    const openEnds = new Set([...tuneHolder.querySelectorAll<HTMLDetailsElement>('details[open]')].map((d) => d.dataset.end))
    // The Load section (weight and balance) sits after the axles, one open at a time with them.
    load = loadBlock(store, openEnds.has('load'), showTerm)
    oneOpenAtATime(load.element, 'build-tune')
    const firstTime = tuneHolder.childElementCount === 0
    const focused = document.activeElement instanceof HTMLElement && box.contains(document.activeElement) ? document.activeElement.id : ''

    const axle = (end: End, open: boolean) => axleTune(store, end, { open, linked, group: 'build-tune', prefix: 'tune', ...(showTerm ? { showTerm } : {}) })
    axles = [axle('front', firstTime || openEnds.has('front')), axle('rear', openEnds.has('rear'))]
    partsHolder.replaceChildren(el('h3', '', t('build.parts')), ...SLOTS.map((s) => slotBlock(s, openSlots.has(s))))
    tuneHolder.replaceChildren(
      el('h3', '', t('build.tune')),
      el('p', 'small', t('build.tuneLead')),
      linkAxles(linked, 'tune', (on) => {
        linked = on
        render()
      }),
      ...axles.map((a) => a.element),
      load.element,
    )
    if (focused) document.getElementById(focused)?.focus()
    refresh()
  }

  store.onChange((change) => (change === 'setting' ? refresh() : render()))
  // Dev mode's Unlock parts (More tab) opens up, or locks again, the parts from later years.
  window.addEventListener(DEV_EVENT, () => render())
  const devBanner = el('p', 'chip warm dev-banner', t('dev.buildBanner'))
  const yearNote = el('p', 'small', t('build.yearNote'))
  const view = truckView(store)
  box.append(devBanner, benchLabel, classRow, blurb, view.element, liveryBlock(store), yearRow, yearNote, summary, partsHolder, tuneHolder, reset, shareBuildBlock(store), truckCardBlock(store, view.garage, view.garageNow))
  render()
  return box
}
