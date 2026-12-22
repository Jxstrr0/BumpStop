/**
 * The paint shop (liveries, Kelbo picked them, 29 November 2026): pick the
 * truck's body style (21 December 2026), its body, trim and stripe colours and its race number, and see the
 * stickers your sponsors have put on it.
 *
 * One livery for the whole garage, saved in its slot (`GarageSave.livery`).
 * Every view of your truck wears it: the build screen, the test track, the
 * raid stage, photo mode and the truck card. The one exception is a
 * privateer's truck on the bench for a contract: that keeps its owner's
 * paint and number.
 *
 * `src/sim/livery.ts` turns the pick and the career into the paint the 3D
 * truck is given; `src/render/livery.ts` draws it.
 *
 * Longlight Supporters (Kelbo picked it, 8 December 2026) also see the three
 * Longlight colours, a one-tap Longlight livery and a Supporter sticker they
 * can peel off. A Longlight colour already on the truck stays on offer to
 * anyone, so nothing is ever taken away.
 */
import { BODY_YEARS } from '../data/bodies'
import type { ClassId } from '../data/classes'
import { SPONSORS, TEAM_IDS } from '../data/career'
import {
  DEFAULT_LIVERY, DEFAULT_NUMBER, LONGLIGHT_LIVERY, MODEL_PAINT, MODEL_STRIPE, NUMBER_RANGE, PAINTS, SUPPORTER_STICKER, TEAM_COLOURS, paintById,
  type Livery, type PaintPick, type TruckPaint,
} from '../data/livery'
import { FIRST_YEAR } from '../data/parts'
import { t, tf, type StringKey } from '../data/strings'
import type { CareerState } from '../sim/career'
import { earnedStickers, factoryBody, playerPaint, privateerPaint } from '../sim/livery'
import { isSupporter, onSupporter } from '../persist/supporter'
import type { BuildStore } from './buildStore'
import { el } from './dom'

// ── The garage's livery, shared by every view ──

let store: BuildStore | null = null
let current: Livery = { ...DEFAULT_LIVERY, peeled: [], bodies: {} }
let careerNow: () => CareerState | null = () => null
let save: (l: Livery) => void = () => {}
const listeners = new Set<() => void>()

/** At page load (`openGarage`): the slot's livery, where the career comes from, and who saves a change. */
export function startLivery(s: BuildStore, l: Livery, career: () => CareerState | null, onSave: (l: Livery) => void): void {
  store = s
  current = l
  careerNow = career
  save = onSave
  refreshLivery()
}

export function livery(): Livery {
  return current
}

/** Pick a new livery: it's saved, and every view of the truck repaints. */
export function setLivery(next: Livery): void {
  current = next
  save(next)
  refreshLivery()
}

/** Something the paint depends on has changed (a new sponsor): every view repaints. */
export function refreshLivery(): void {
  for (const fn of listeners) fn()
}

/** Call `fn` whenever the paint may have changed. */
export function onLiveryChange(fn: () => void): () => void {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

/**
 * The paint for the truck on the bench in a class: a privateer's own on a
 * contract truck, yours otherwise, with the stickers the career has earned.
 */
export function benchPaint(cls: ClassId): TruckPaint {
  const bench = store?.bench()
  const year = store?.year() ?? FIRST_YEAR
  if (bench?.kind === 'contract' && bench.number !== undefined) return privateerPaint(bench.number, cls, year)
  return playerPaint(current, cls, year, careerNow(), isSupporter())
}

/** A class's truck comes new from the factory again (you've bought one): the body you picked for the last one goes with it. */
export function freshBody(cls: ClassId): void {
  setLivery({ ...current, bodies: { ...current.bodies, [cls]: undefined } })
}

// A Supporter answer that changes (signed in on another tab, a yes run out) repaints the truck.
onSupporter(() => refreshLivery())

// ── The paint shop on the build screen ──

/** A swatch's colour as the class wears it (Factory is that class's own). */
function swatchHex(p: PaintPick, slot: 'body' | 'trim' | 'stripe', cls: ClassId): string {
  if (p !== 'factory') return paintById(p).hex
  return slot === 'stripe' ? MODEL_STRIPE : MODEL_PAINT[cls][slot]
}

function pickName(p: PaintPick): string {
  return p === 'factory' ? t('livery.factory') : t(paintById(p).name)
}

let ids = 0

/** The paint shop: a fold under the 3D truck on the build screen. */
export function liveryBlock(s: BuildStore): HTMLElement {
  const box = el('details', 'share-build paint-shop')
  box.append(el('summary', '', t('livery.title')), el('p', 'small', t('livery.lead')))
  const contract = el('p', 'small chip-note')
  box.append(contract)

  const slots: { slot: 'body' | 'trim' | 'stripe'; label: StringKey; hint?: StringKey }[] = [
    { slot: 'body', label: 'livery.body' },
    { slot: 'trim', label: 'livery.trim', hint: 'livery.trimHint' },
    { slot: 'stripe', label: 'livery.stripe' },
  ]
  const groups = slots.map(({ slot, label, hint }) => {
    const set = el('fieldset', 'swatch-set')
    const legend = el('legend', 'setting-label', t(label))
    const now = el('span', 'swatch-now')
    legend.append(' ', now)
    set.append(legend)
    if (hint) set.append(el('p', 'small', t(hint)))
    const row = el('div', 'swatches')
    const picks: PaintPick[] = ['factory', ...PAINTS.map((p) => p.id)]
    const buttons = picks.map((pick) => {
      const b = el('button', 'swatch')
      b.type = 'button'
      b.dataset.pick = pick
      b.setAttribute('aria-label', `${t(label)}: ${pickName(pick)}`)
      b.title = pick === 'factory' ? t('livery.factoryHint') : pickName(pick)
      if (pick === 'factory') b.append(el('span', 'swatch-f', 'F'))
      if (pick !== 'factory' && paintById(pick).supporter) b.dataset.supporter = 'yes'
      b.addEventListener('click', () => setLivery({ ...current, [slot]: pick }))
      row.append(b)
      return b
    })
    set.append(row)
    return {
      set,
      update(cls: ClassId) {
        const chosen = current[slot]
        now.textContent = `· ${pickName(chosen)}`
        for (const b of buttons) {
          const pick = b.dataset.pick as PaintPick
          b.style.setProperty('--swatch', swatchHex(pick, slot, cls))
          b.setAttribute('aria-pressed', String(pick === chosen))
          if (b.dataset.supporter) b.hidden = !isSupporter() && pick !== chosen
        }
      },
    }
  })
  // The body style: the factory's, or one you pick from those out by now.
  const style = el('fieldset', 'swatch-set')
  const styleRow = el('div', 'btn-row')
  style.append(el('legend', 'setting-label', t('livery.style')), el('p', 'small', t('livery.styleHint')), styleRow)
  function renderStyle(cls: ClassId): void {
    const picked = current.bodies[cls]
    const buttons = [undefined, ...BODY_YEARS[cls]].map((year) => {
      const label = year === undefined ? tf('livery.styleFactory', { year: String(factoryBody(cls, s.year(), careerNow())) }) : String(year)
      const b = el('button', 'btn chip-btn', label)
      b.type = 'button'
      if (year === undefined) b.title = t('livery.styleFactoryHint')
      b.disabled = year !== undefined && year > s.year()
      if (b.disabled) b.textContent = tf('livery.styleLater', { year: label })
      b.setAttribute('aria-pressed', String(year === picked))
      b.addEventListener('click', () => {
        setLivery({ ...current, bodies: { ...current.bodies, [cls]: year } })
        ;(styleRow.querySelector('[aria-pressed="true"]') as HTMLElement | null)?.focus()
      })
      return b
    })
    styleRow.replaceChildren(...buttons)
  }

  // The Longlight livery in one tap (Supporters only).
  const ll = el('div', 'swatch-set ll-livery')
  const llBtn = el('button', 'btn ll-livery-btn', t('livery.longlight'))
  llBtn.type = 'button'
  llBtn.addEventListener('click', () => setLivery({ ...current, ...LONGLIGHT_LIVERY }))
  ll.append(llBtn, el('p', 'small ll-hint', t('livery.longlightHint')))
  box.append(style, ll, ...groups.map((g) => g.set))

  // The race number.
  const numId = `livery-number-${++ids}`
  const numRow = el('div', 'setting livery-number')
  const numLabel = el('label', 'setting-label', t('livery.number'))
  numLabel.htmlFor = numId
  const input = el('input')
  input.id = numId
  input.type = 'number'
  input.inputMode = 'numeric'
  input.min = String(NUMBER_RANGE.min)
  input.max = String(NUMBER_RANGE.max)
  input.step = '1'
  const numHint = el('p', 'small')
  numRow.append(numLabel, input, numHint)
  box.append(numRow)
  input.addEventListener('change', () => {
    const raw = input.value.trim()
    const n = Number(raw)
    const number = raw === '' ? null : Number.isInteger(n) && n >= NUMBER_RANGE.min && n <= NUMBER_RANGE.max ? n : current.number
    setLivery({ ...current, number })
  })

  // The stickers.
  const stickers = el('fieldset', 'swatch-set sticker-set')
  stickers.append(el('legend', 'setting-label', t('livery.stickers')))
  const stickerBody = el('div')
  stickers.append(stickerBody)
  box.append(stickers)

  // The rivals' colours, as a key.
  const rivals = el('div', 'rival-colours')
  rivals.append(el('p', 'small', t('livery.rivals')))
  const list = el('ul', 'rival-list')
  for (const id of TEAM_IDS) {
    const c = TEAM_COLOURS[id]
    const li = el('li')
    const chip = el('span', 'rival-chip')
    chip.setAttribute('aria-hidden', 'true')
    chip.style.setProperty('--a', paintById(c.body).hex)
    chip.style.setProperty('--b', paintById(c.trim).hex)
    chip.style.setProperty('--c', paintById(c.stripe).hex)
    li.append(chip, tf('livery.rivalLine', { team: t(`team.${id}` as StringKey), body: t(paintById(c.body).name), stripe: t(paintById(c.stripe).name).toLowerCase() }))
    list.append(li)
  }
  rivals.append(list)
  box.append(rivals)

  const reset = el('button', 'btn', t('livery.reset'))
  reset.type = 'button'
  reset.addEventListener('click', () => setLivery({ ...DEFAULT_LIVERY, peeled: current.peeled }))
  const row = el('div', 'btn-row')
  row.append(reset)
  box.append(row)

  function renderStickers(): void {
    const career = careerNow()
    const earned = earnedStickers(career)
    stickerBody.replaceChildren()
    // The Longlight Supporter sticker: peel it off like any small one.
    const supporter = isSupporter() ? [{ id: SUPPORTER_STICKER, text: t('livery.supporterSticker'), title: false }] : []
    if (!career) {
      stickerBody.append(el('p', 'small', t('livery.stickersFree')))
      if (supporter.length === 0) return
    } else if (earned.length === 0) {
      stickerBody.append(el('p', 'small', tf('livery.stickersNone', { rep: String(SPONSORS[0]!.rep) })))
      if (supporter.length === 0) return
    }
    for (const st of [...supporter, ...(career ? earned : [])]) {
      if (st.title) {
        stickerBody.append(el('p', 'small', tf('livery.titleSticker', { name: st.text })))
        continue
      }
      const id = `sticker-${++ids}`
      const line = el('div', 'check-line')
      const box = el('input')
      box.type = 'checkbox'
      box.id = id
      box.checked = !current.peeled.includes(st.id)
      box.addEventListener('change', () => {
        const peeled = current.peeled.filter((p) => p !== st.id)
        if (!box.checked) peeled.push(st.id)
        setLivery({ ...current, peeled })
      })
      const label = el('label', '', st.text)
      label.htmlFor = id
      line.append(box, label)
      stickerBody.append(line)
    }
    if (supporter.length > 0 || earned.some((st) => !st.title)) stickerBody.append(el('p', 'small', t('livery.peelHint')))
  }

  function render(): void {
    const cls = s.cls()
    ll.hidden = !isSupporter()
    renderStyle(cls)
    for (const g of groups) g.update(cls)
    const fallback = DEFAULT_NUMBER[cls]
    input.placeholder = String(fallback)
    if (document.activeElement !== input) input.value = current.number === null ? '' : String(current.number)
    numHint.textContent = tf('livery.numberHint', { n: String(fallback) })
    const bench = s.bench()
    contract.hidden = !(bench?.kind === 'contract' && bench.number !== undefined)
    if (!contract.hidden) contract.textContent = tf('livery.contract', { n: String(bench!.number) })
    renderStickers()
  }

  onLiveryChange(render)
  s.onChange((change) => {
    if (change === 'class' || change === 'year' || change === 'bench') render()
  })
  render()
  return box
}
