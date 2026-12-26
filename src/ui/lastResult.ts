/**
 * The last raid's results card, kept until the player taps on from it, so a
 * phone that drops the page doesn't lose it (or the guide's last step, which
 * is to read it). The money and the reputation are already in the save by
 * then: this is only the card, on this phone (`bumpstop.result`), like the
 * guide's own place. Never in a save, a code or the cloud copy.
 *
 * It belongs to one career at one raid on the calendar. Anything else in the
 * garage (another slot, an older save, a new career) doesn't show it.
 */
import { phoneStorage } from '../persist/phoneStorage'
import type { CareerState, Settlement } from '../sim/career'
import { el } from './dom'

const KEY = 'bumpstop.result'

/** A line of the finishing table as it reads on the page: place, who, time, and whether it's you. */
type Row = [pos: string, who: string, time: string, you: boolean]

export interface LastResult {
  settlement: Settlement
  table: HTMLElement | null
}

interface Kept {
  of: string
  settlement: Settlement
  rows: Row[] | null
}

/** Which career, and how far along: the calendar has moved on by the time a result is kept. */
const placeOf = (slot: number, c: CareerState) => [slot, c.seed, c.season, c.next].join(':')

export function keepResult(slot: number, c: CareerState, r: LastResult, storage: Pick<Storage, 'setItem'> | undefined = phoneStorage()): void {
  const rows = r.table && [...r.table.querySelectorAll('tr')].map((tr): Row => {
    const text = [...tr.children].map((td) => td.textContent ?? '')
    return [text[0] ?? '', text[1] ?? '', text[2] ?? '', tr.classList.contains('you')]
  })
  const kept: Kept = { of: placeOf(slot, c), settlement: r.settlement, rows }
  try {
    storage?.setItem(KEY, JSON.stringify(kept))
  } catch {
    // Nowhere to keep it: the card lasts until the page closes.
  }
}

export function dropResult(storage: Pick<Storage, 'removeItem'> | undefined = phoneStorage()): void {
  try {
    storage?.removeItem(KEY)
  } catch {
    // Nothing kept.
  }
}

/** The card this career hasn't moved on from yet, or null. */
export function readResult(slot: number, c: CareerState, storage: Pick<Storage, 'getItem'> | undefined = phoneStorage()): LastResult | null {
  try {
    const kept = JSON.parse(storage?.getItem(KEY) ?? 'null') as Kept | null
    if (!kept || kept.of !== placeOf(slot, c) || !kept.settlement) return null
    return { settlement: kept.settlement, table: kept.rows && tableOf(kept.rows) }
  } catch {
    return null
  }
}

/** The table again, as `raidTable` (raid.ts) draws it. */
function tableOf(rows: Row[]): HTMLElement {
  const table = el('table', 'raid-table')
  for (const [pos, who, time, you] of rows) {
    const tr = el('tr', you ? 'you' : '')
    tr.append(el('td', 'pos', pos), el('td', 'who', who), el('td', 'time', time))
    table.append(tr)
  }
  return table
}
