/**
 * The "not saved" bar: the game is played on five tabs, and only the Saves
 * page used to say that saving had stopped. It shows over any tab while the
 * last save failed or the open slot can't be read, and goes away by itself
 * once a save works. Hide puts it away until the next time saving stops.
 */
import { t, tf } from '../data/strings'
import { el } from './dom'
import type { Garage, SaveStatus } from './garage'
import { openSaves } from './saves'

export function saveBar(garage: Garage): HTMLElement {
  const bar = el('div', 'update-bar save-bar')
  bar.setAttribute('role', 'status')
  bar.setAttribute('aria-label', t('saveBar.label'))
  const text = el('p')
  const hide = el('button', 'btn update-later', t('saveBar.hide'))
  hide.type = 'button'
  const go = el('button', 'btn btn-go update-go')
  go.type = 'button'
  bar.append(text, hide, go)

  let hidden = false
  function draw(s: SaveStatus): void {
    const stopped = s.kind === 'failed' || s.kind === 'readOnly'
    if (!stopped) hidden = false
    bar.hidden = !stopped || hidden
    if (!stopped) return
    const unread = s.kind === 'readOnly' && s.unread
    text.textContent = s.kind === 'failed' ? t('saveBar.failed') : tf(unread ? 'saves.status.unread' : 'saves.status.readOnly', { n: String(garage.slot) })
    go.textContent = t(unread ? 'saveBar.reload' : 'saveBar.toSaves')
    // The garage that didn't open is worth saying on the start screen too; the rest waits behind it.
    bar.classList.toggle('over-start', unread)
    go.onclick = unread ? () => location.reload() : () => openSaves(s.kind === 'failed' ? 'code' : 'phone')
  }
  hide.addEventListener('click', () => {
    hidden = true
    bar.hidden = true
  })
  garage.onStatus(draw)
  draw(garage.status())
  return bar
}
