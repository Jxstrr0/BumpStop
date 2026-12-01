/**
 * "What this raid asks for" (Kelbo's playtest, 1 December 2026: "fit the
 * part to the scenario"): a short checklist on each raid's card. One row per
 * thing the raid's roads ask for (`raidNeeds` in `src/sim/raidNeeds.ts`),
 * with a chip that says Fitted, Not fitted or the year it comes out (always a
 * word, never colour alone), and a button that jumps to the part's slot on
 * the Build tab.
 */
import type { ClassId } from '../data/classes'
import type { TruckBuild } from '../data/kit'
import type { Raid } from '../data/raids'
import { t, tf } from '../data/strings'
import { needOnSale, raidNeeds } from '../sim/raidNeeds'
import { el } from './dom'
import { jumpTo } from './fixes'

/** The checklist for a raid, against the truck on the bench (`b`; null with no truck yet). Null if the raid asks for nothing special. */
export function raidNeedsCard(raid: Raid, cls: ClassId, b: TruckBuild | null, year: number): HTMLElement | null {
  const needs = raidNeeds(raid, cls, b)
  if (!needs.length) return null
  const wrap = el('div', 'raid-needs')
  wrap.append(el('p', 'label', t('need.title')))
  const list = el('ul', 'needs-list')
  for (const n of needs) {
    const li = el('li', 'need-row')
    const onSale = needOnSale(n, year)
    // The trace rule: a word on every chip, cool when it's on the truck, amber when it could be, plain when it isn't out yet.
    const chip = n.fitted === true ? el('span', 'chip cool', t('need.fitted'))
      : !onSale ? el('span', 'chip', n.from === null ? t('need.none') : tf('need.from', { year: String(n.from) }))
        : n.fitted === false ? el('span', 'chip warm', t('need.notFitted'))
          : el('span', 'chip', t('need.onSale'))
    const words = el('span', 'need-words')
    words.append(chip, ' ', el('strong', '', t(n.title)), ' ', el('span', 'small', tf(n.why, { km: String(n.amount), n: String(n.amount) })))
    li.append(words)
    // A jump to the slot when there's something to change there.
    if (b && n.fitted === false && onSale) {
      const go = el('button', 'btn small-btn need-go', t('need.go'))
      go.type = 'button'
      go.setAttribute('aria-label', tf('need.goLabel', { what: t(n.title) }))
      go.addEventListener('click', () => {
        jumpTo({ kind: 'slot', slot: n.slot })
      })
      li.append(go)
    }
    list.append(li)
  }
  wrap.append(list)
  return wrap
}
