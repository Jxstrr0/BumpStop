/**
 * The "not saved" bar: the game is played on five tabs, and only the Saves
 * page used to say that saving had stopped. It shows over any tab while the
 * last save failed or the open slot can't be read, and goes away by itself
 * once a save works. Hide puts it away until the next time saving stops.
 *
 * It also says when cloud backup is paused because another phone's game is in
 * the cloud (persist/cloud.ts), since the choice is on the Saves page.
 */
import { t, tf } from '../data/strings'
import type { Cloud } from '../persist/cloud'
import { el } from './dom'
import type { Garage, SaveStatus } from './garage'
import { openSaves } from './saves'

export function saveBar(garage: Garage, cloud: Cloud): HTMLElement {
  const bar = el('div', 'update-bar save-bar')
  bar.setAttribute('role', 'status')
  const text = el('p')
  const hide = el('button', 'btn update-later', t('saveBar.hide'))
  hide.type = 'button'
  const go = el('button', 'btn btn-go update-go')
  go.type = 'button'
  bar.append(text, hide, go)

  // Which of the two Hide put away, if either.
  let hidden: 'save' | 'cloud' | null = null
  let showing: 'save' | 'cloud' | null = null
  function draw(s: SaveStatus): void {
    const stopped = s.kind === 'failed' || s.kind === 'readOnly'
    const paused = cloud.state.on && cloud.error === 'newer'
    showing = stopped ? 'save' : paused ? 'cloud' : null
    if (!showing) hidden = null
    bar.hidden = !showing || hidden === showing
    bar.setAttribute('aria-label', t(showing === 'cloud' ? 'saveBar.cloudLabel' : 'saveBar.label'))
    if (!showing) return
    const unread = s.kind === 'readOnly' && s.unread
    text.textContent = !stopped ? t('saveBar.cloudPaused') : s.kind === 'failed' ? t('saveBar.failed') : tf(unread ? 'saves.status.unread' : 'saves.status.readOnly', { n: String(garage.slot) })
    go.textContent = t(unread ? 'saveBar.reload' : 'saveBar.toSaves')
    // The garage that didn't open is worth saying on the start screen too; the rest waits behind it.
    bar.classList.toggle('over-start', unread)
    go.onclick = unread ? () => location.reload() : () => openSaves(!stopped ? 'cloud' : s.kind === 'failed' ? 'code' : 'phone')
  }
  hide.addEventListener('click', () => {
    hidden = showing
    bar.hidden = true
  })
  garage.onStatus(draw)
  const before = cloud.onChange
  cloud.onChange = () => {
    before?.()
    draw(garage.status())
  }
  draw(garage.status())
  return bar
}
