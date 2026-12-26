/**
 * The start screen (v1.47.0.0, Kelbo, 8 December 2026: one start screen layout
 * in every Longlight game, each keeping its own look, and it opens on every
 * launch). It sits over the tabs until the player picks something:
 *
 *   a picture of a truck in the air and the name on its door plate (the game's own look),
 *   one big button: Continue with where you are, or Start on a first visit,
 *   this game's extras: Shakedown, the daily, then Build, Test, Raid (each opens its tab),
 *   the row every Longlight game shares, always in this order: Saves (with a
 *   dot for how safe the garage is, the Settings Saves card's count), Settings
 *   and Help,
 *   the studio foot: the Supporter line and "A Longlight Interactive game · v…".
 *
 * Saves, Settings and Help open their parts of the More tab. Keep new start
 * screen buttons in the extras, never in the shared row.
 */
import { track } from '../analytics'
import { CLASSES, type ClassId } from '../data/classes'
import { t, tf, type StringKey } from '../data/strings'
import type { Cloud } from '../persist/cloud'
import { lastBackupAt } from '../persist/safety'
import { hasProgress } from '../persist/save'
import { slotSummary } from '../persist/slots'
import { el, reveal, svg } from './dom'
import { firstRunDue } from './firstRun'
import type { Garage } from './garage'
import { openSaves } from './saves'
import { safePlaces } from './settings'
import { shakedownLabel } from './shakedown'
import { supporterLine } from './supporterLine'
import { readTab, type TabId } from './tabs'

/** The studio's single-colour maple leaf, the same path as longlight.games. */
const MAPLE_LEAF =
  'm11.46 24 0.27-5.14a0.57 0.57 0 0 0-0.66-0.58l-5.12 0.9 0.69-1.91a0.39 0.39 0 0 0-0.12-0.43l-5.6-4.54 1.26-0.59a0.39 0.39 0 0 0 0.2-0.47l-1.11-3.41 3.23 0.68a0.39 0.39 0 0 0 0.43-0.23l0.63-1.47 2.52 2.7a0.39 0.39 0 0 0 0.66-0.34l-1.21-6.27 1.95 1.13a0.39 0.39 0 0 0 0.54-0.16l1.98-3.88 1.98 3.88a0.39 0.39 0 0 0 0.54 0.16l1.95-1.13-1.21 6.27a0.39 0.39 0 0 0 0.66 0.34l2.52-2.7 0.63 1.47a0.39 0.39 0 0 0 0.43 0.23l3.23-0.68-1.11 3.41a0.39 0.39 0 0 0 0.2 0.47l1.26 0.59-5.6 4.54a0.39 0.39 0 0 0-0.12 0.43l0.69 1.91-5.12-0.9a0.57 0.57 0 0 0-0.66 0.58l0.27 5.14z'

export interface StartParts {
  garage: Garage
  cloud: Cloud
  /** Bring a tab on screen. */
  show(id: TabId): void
  /** Open the daily over everything; `done` runs when it closes. */
  daily(done: () => void): void
  /** The More tab's Settings and Help panels, to scroll to. */
  settings: HTMLElement
  help: HTMLElement
}

const className = (cls: ClassId) => t(CLASSES.find((c) => c.id === cls)!.name)

/** The shared row's three drawings, the same in every Longlight game. */
const SHARED_ICONS: Record<'saves' | 'settings' | 'help', [string, Record<string, string | number>][]> = {
  saves: [['path', { d: 'M4 8h16v11H4z' }], ['path', { d: 'M5 8l2-3h10l2 3' }], ['path', { d: 'M10 12h4' }]],
  settings: [['path', { d: 'M4 7h9M17 7h3M4 17h3M11 17h9' }], ['circle', { cx: 15, cy: 7, r: 2 }], ['circle', { cx: 9, cy: 17, r: 2 }]],
  help: [
    ['circle', { cx: 12, cy: 12, r: 8.5 }],
    ['path', { d: 'M9.6 9.5a2.5 2.5 0 0 1 4.8.9c0 1.7-2.4 2-2.4 3.6' }],
    ['circle', { cx: 12, cy: 17, r: 0.6, fill: 'currentColor' }],
  ],
}

function sharedButton(kind: 'saves' | 'settings' | 'help', label: StringKey): HTMLButtonElement {
  const b = el('button', 'start-shared-btn')
  b.type = 'button'
  const pic = svg('svg', { viewBox: '0 0 24 24', width: 20, height: 20, 'aria-hidden': 'true' })
  for (const [tag, attrs] of SHARED_ICONS[kind]) pic.append(svg(tag as 'path', attrs))
  b.append(pic, el('span', '', t(label)))
  return b
}

/** Where the open garage stands, for the Continue button: the truck on the bench and the raid, if one is on. */
export function whereLine(garage: Garage): string {
  const sum = slotSummary(garage.current())
  const bench = tf('saves.line', { cls: className(sum.cls), year: String(sum.year) })
  if (!sum.raid) return bench
  const raid = t(sum.raid.name)
  return sum.raid.done ? tf('saves.raidDone', { raid }) : tf('saves.raidLine', { raid, n: String(sum.raid.stage + 1), total: String(sum.raid.stages) })
}

export function startScreen(p: StartParts): HTMLElement {
  const box = el('section', 'start-screen')
  box.setAttribute('aria-label', t('game.name'))
  const inner = el('div', 'start-inner')

  const head = el('header', 'title start-title')
  const h1 = el('h1')
  h1.append(el('span', 'hi', t('game.name')))
  head.append(h1, el('p', 'tagline', t('game.tagline')))

  const close = (): void => {
    box.hidden = true
    document.documentElement.classList.remove('on-start')
  }
  // The big button: Continue (back to the last tab) once there's anything in the garage, else Start on the career.
  const started = hasProgress(p.garage.current())
  const go = (id: TabId, then?: () => void, how?: string) => () => {
    close()
    // src/analytics.ts: past the start screen, which way, and whether the garage was fresh.
    track('game_started', { how: how ?? id, first: !started })
    p.show(id)
    then?.()
  }
  const main = el('button', 'btn start-main')
  main.type = 'button'
  main.append(el('strong', '', t(started ? 'start.continue' : 'start.start')), el('small', '', started ? whereLine(p.garage) : t(firstRunDue() ? 'start.startSub' : 'start.startSubSeen')))
  main.addEventListener('click', go(started ? readTab() : 'career', undefined, started ? 'continue' : 'new'))

  // This game's extras: the daily, then its other areas. The daily comes back here when it closes.
  const extras = el('div', 'start-extras')
  const daily = el('button', 'btn start-daily')
  daily.type = 'button'
  const drawDaily = () => {
    const now = shakedownLabel()
    daily.replaceChildren(el('strong', '', now.title), el('small', '', now.sub))
    daily.disabled = !now.open
  }
  drawDaily()
  daily.addEventListener('click', () => {
    track('game_started', { how: 'daily', first: !started })
    p.daily(() => {
      drawDaily()
      daily.focus()
    })
  })
  extras.append(daily)
  for (const [id, label] of [['build', 'tabs.build'], ['test', 'tabs.test'], ['raid', 'tabs.raid']] as const) {
    const b = el('button', 'btn', t(label))
    b.type = 'button'
    b.addEventListener('click', go(id))
    extras.append(b)
  }

  // The shared row: Saves, Settings, Help.
  const shared = el('nav', 'start-shared')
  shared.setAttribute('aria-label', t('start.shared'))
  const saves = sharedButton('saves', 'start.saves')
  const dot = el('i', 'start-dot')
  dot.setAttribute('aria-hidden', 'true')
  saves.append(dot)
  const c = p.cloud.state
  const places = safePlaces(lastBackupAt(), c.on, c.on && !p.cloud.error && c.last > 0)
  dot.hidden = !started
  dot.classList.toggle('ok', places > 1)
  saves.setAttribute('aria-label', !started ? t('start.saves') : places > 1 ? tf('start.savesOk', { n: String(places) }) : t('start.savesWarn'))
  saves.addEventListener('click', go('more', () => openSaves('phone'), 'saves'))
  const settings = sharedButton('settings', 'start.settings')
  settings.addEventListener('click', go('more', () => reveal(p.settings, { behavior: 'auto', block: 'start' }), 'settings'))
  const help = sharedButton('help', 'start.help')
  help.addEventListener('click', go('more', () => reveal(p.help, { behavior: 'auto', block: 'start' }), 'help'))
  shared.append(saves, settings, help)

  const foot = el('footer', 'start-foot')
  // Made in Canada (Kelbo, 17 Dec 2026): the same maple leaf as longlight.games, in the line's own colour.
  const version = el('p', 'start-version', t('start.made'))
  const leaf = svg('svg', { class: 'start-leaf', viewBox: '0 0 24 24', 'aria-hidden': 'true', focusable: 'false' })
  leaf.append(svg('path', { d: MAPLE_LEAF }))
  version.append(leaf, ' ·\u00a0', tf('start.version', { v: __GAME_VERSION__ }))
  foot.append(supporterLine(false), version)

  // Decoration: a frame of the real game, so screen readers skip it.
  const photo = el('img', 'start-photo')
  photo.src = './start-truck.webp'
  photo.alt = ''
  photo.width = 860
  photo.height = 817
  inner.append(photo, head, main, extras, shared, foot)
  box.append(inner)
  document.documentElement.classList.add('on-start')
  return box
}
