/**
 * The first minute (22 December 2026): a new player's Start goes straight to
 * the test track, in a truck with thin shocks. It breaks in about 12 seconds,
 * one tap fits bigger shocks, and the same road shows the difference: break it,
 * read why, fix it, go again. Then their own garage opens on the career.
 *
 * It's the real test track (shopPanel) with a truck of its own, so nothing
 * here touches the player's garage or save. Shown once a phone.
 */
import { FIRST_RUN } from '../data/feel'
import { t, tf, type StringKey } from '../data/strings'
import { makeBuildStore } from './buildStore'
import { breakPlace } from './breakFeel'
import { el } from './dom'
import { shopPanel } from './shop'

const KEY = 'bumpstop.firstRun'

/** True until this phone has had the coached run (or skipped it). */
export function firstRunDue(): boolean {
  try {
    return localStorage.getItem(KEY) === null
  } catch {
    // No storage, so no way to remember it: don't show it on every visit.
    return false
  }
}

function button(text: string, cls: string, onTap: () => void): HTMLButtonElement {
  const b = el('button', cls, text)
  b.type = 'button'
  b.addEventListener('click', onTap)
  return b
}

/** Open the coached run over `app`. `done` runs when it closes, however it closes. */
export function openFirstRun(app: HTMLElement, done: () => void): void {
  try {
    localStorage.setItem(KEY, 'seen')
  } catch { /* fine: it still plays */ }

  const store = makeBuildStore()
  const fit = (dampers: string) => {
    const b = store.truck().build
    store.setBuild({ ...b, parts: { ...b.parts, dampers } }, 'part')
  }
  fit(FIRST_RUN.weak)

  const page = el('div', 'first-run')
  page.setAttribute('role', 'dialog')
  page.setAttribute('aria-modal', 'true')
  page.setAttribute('aria-label', t('shop.title'))
  const line = el('p', 'coach-line', t('first.loading'))
  line.setAttribute('role', 'status')
  const say = (text: string) => {
    if (line.textContent !== text) line.textContent = text
  }

  let run: { begin: () => void; stop: () => void; fast: () => void } | null = null
  /** The lap the first truck broke on; 0 while it's still running. */
  let before = 0
  let near = false

  let closed = false
  const close = () => {
    if (closed) return
    closed = true
    run?.stop()
    page.remove()
    app.inert = false
    done()
  }

  const again = () => {
    fit(FIRST_RUN.strong)
    near = false
    run?.begin()
  }

  const panel = shopPanel(store, undefined, {
    line,
    ready: (r) => { run = r },
    // The test track's own page has the numbers, but the lesson needs the picture: on to the garage.
    failed: () => close(),
    frame(lap, heat) {
      if (heat >= 0.6) near = true
      if (before === 0) say(t(near ? 'first.near' : lap < 2 ? 'first.watch' : 'first.heat'))
      else if (lap <= before) say(t('first.again'))
      else {
        run?.fast()
        say(tf('first.past', { lap: String(before) }))
      }
    },
    ended(broken, lap) {
      if (before === 0 && broken) {
        before = lap
        const words = tf('first.broke', {
          lap: String(lap),
          what: t(`fail.${broken.kind}` as StringKey).toLowerCase(),
          where: breakPlace(broken).toLowerCase(),
        })
        return { words, button: button(t('first.fit'), 'btn start-btn', again) }
      }
      const words = broken ? tf('first.better', { after: String(lap), before: String(before) }) : t('first.lasted')
      return { words, button: button(t('first.go'), 'btn start-btn', close) }
    },
  })
  const skip = button(t('first.skip'), 'btn chip-btn size-btn', close)
  panel.querySelector('.live-top')?.append(skip)
  page.append(panel)
  app.inert = true
  document.body.append(page)
  run!.begin()
}
