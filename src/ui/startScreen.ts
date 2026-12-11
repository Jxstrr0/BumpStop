/**
 * The start screen (v1.47.0.0, Kelbo, 8 December 2026: one start screen layout
 * in every Longlight game, each keeping its own look, and it opens on every
 * launch). It sits over the tabs until the player picks something:
 *
 *   the roadbook strip and the title (the game's own look),
 *   one big button: Continue with where you are, or Start on a first visit,
 *   this game's extras: Build, Test, Raid (each opens its tab),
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
import type { Garage } from './garage'
import { roadbookStrip } from './preview'
import { openSaves } from './saves'
import { safePlaces } from './settings'
import { supporterLine } from './supporterLine'
import { readTab, type TabId } from './tabs'

export interface StartParts {
  garage: Garage
  cloud: Cloud
  /** Bring a tab on screen. */
  show(id: TabId): void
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
  head.append(el('p', 'kicker', t('preview.kicker')), h1, el('p', 'tagline', t('game.tagline')))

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
  main.append(el('strong', '', t(started ? 'start.continue' : 'start.start')), el('small', '', started ? whereLine(p.garage) : t('start.startSub')))
  main.addEventListener('click', go(started ? readTab() : 'career', undefined, started ? 'continue' : 'new'))

  // This game's extras: its other areas.
  const extras = el('div', 'start-extras')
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
  foot.append(supporterLine(false), el('p', 'start-version', tf('start.version', { v: __GAME_VERSION__ })))

  inner.append(roadbookStrip(), head, main, extras, shared, foot)
  box.append(inner)
  document.documentElement.classList.add('on-start')
  return box
}
