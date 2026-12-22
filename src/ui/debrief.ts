/**
 * The driver's debrief on screen (1.58): on the garage's results card after
 * a contract or your own entry, and on a free-play raid's final results.
 * What it says is worked out in `src/sim/debrief.ts`.
 */
import type { TruckBuild } from '../data/kit'
import { FAILURES } from '../data/failures'
import { t, tf, type StringKey } from '../data/strings'
import type { Debrief, Trouble } from '../sim/debrief'
import { isUnderPart, type Stop } from '../sim/raid'
import { el, num } from './dom'
import { jumpTo, stopFix } from './fixes'
import { groundName } from './paceCheck'
import { lostTime, lowFirst, ordinal } from './raid'

/** "Cut tire: rear left" */
function stopName(st: Stop): string {
  if (st.kind === 'slide' || st.kind === 'ice' || st.kind === 'bogged' || st.kind === 'hungUp') return t(`debrief.kind.${st.kind}` as StringKey)
  if (isUnderPart(st.kind)) return tf('debrief.what', { what: t('debrief.kind.under'), where: t(`raidUi.under.${st.kind}` as StringKey) })
  const where = st.kind === 'frame' ? `zone.${st.zone ?? 'centre'}` : `corner.${st.corner}`
  return tf('debrief.what', { what: t(FAILURES[st.kind].name), where: t(where as StringKey) })
}

function troubleText(x: Trouble): string {
  const words = {
    n: String(x.count), lost: lostTime(x.lost), stage: String(x.stage + 1), km: num(x.first.at / 1000), ground: groundName(x.ground),
  }
  if (x.count > 1) return tf('debrief.times', words)
  return tf(x.first.fix === 'sweep' ? 'debrief.towed' : 'debrief.once', words)
}

/** `jumps` turns each fix into a button to its part or slider, for a truck that's still on the build screen. */
export function debriefBlock(d: Debrief, build: TruckBuild, year: number, jumps: boolean): HTMLElement {
  const box = el('section', 'debrief')
  box.setAttribute('aria-label', t('debrief.head'))
  box.append(el('h4', 'raid-sub', t('debrief.head')))
  const lead = d.stops === 0 ? t('debrief.clean') : tf(d.stops === 1 ? 'debrief.stopsOne' : 'debrief.stops', { n: String(d.stops), lost: lostTime(d.lost) })
  box.append(el('p', 'readout-line', d.without === null ? lead : `${lead} ${tf('debrief.without', { pos: ordinal(d.without) })}`))
  if (d.troubles.length) {
    const list = el('ul', 'raid-list')
    for (const x of d.troubles) {
      const li = el('li')
      li.append(el('b', 'hot-text', stopName(x.first)), el('br'), troubleText(x))
      const { text, jump } = stopFix(x.first, build, year)
      li.append(el('br'), tf('debrief.help', { fix: lowFirst(t(text)) }))
      if (jumps && jump) {
        const go = el('button', 'btn small-btn', t('debrief.show'))
        go.type = 'button'
        go.addEventListener('click', () => jumpTo(jump))
        li.append(' ', go)
      }
      list.append(li)
    }
    box.append(list)
  }
  if (d.ride) {
    box.append(el('p', 'small', tf(d.ride.feel < 1 ? 'debrief.rideSlow' : 'debrief.rideFast', { ground: groundName(d.ride.ground), pct: num(Math.abs(d.ride.feel - 1) * 100) })))
  }
  return box
}
