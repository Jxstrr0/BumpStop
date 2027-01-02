/**
 * Bump Stop's entry point. It opens the garage slot from last time (plan
 * PR 8), then shows one screen: the career's look ("Works livery", 1.55) with the
 * career (plan PR 9), the build screen (plan PR 3), the shop's rigs
 * and the report (plan PR 4), which test the truck, the raids (plan PR 7),
 * which race it, the saves and backups, the help (plan PR 11), and the
 * settings (graphics and offline play, plan PR 12), split over the bottom
 * tabs (`src/ui/tabs.ts`). Then it hides the loading screen and starts the
 * offline worker.
 */
import '@fontsource/space-grotesk/latin-500.css'
import '@fontsource/kanit/latin-600-italic.css'
import '@fontsource/kanit/latin-800-italic.css'
import '@fontsource/overpass/latin-400.css'
import '@fontsource/overpass/latin-700.css'
import '@fontsource/overpass-mono/latin-400.css'
import '@fontsource/overpass-mono/latin-600.css'
import './style.css'
import './ui/feel.css'
import { startPlayCounts, track } from './analytics'
import type { ClassId } from './data/classes'
import { t } from './data/strings'
import { buildPanel } from './ui/buildScreen'
import { careerPanel } from './ui/career'
import { contestPanel } from './ui/contest'
import { applyDev, devPanel } from './ui/devMode'
import { el, reveal } from './ui/dom'
import { openGarage, type Garage } from './ui/garage'
import { helpPanel } from './ui/help'
import { benchPaint } from './ui/livery'
import { bindLoadingScreen } from './ui/loading'
import { roadbookStrip } from './ui/preview'
import { reloadNewest, startOffline } from './pwa/register'
import { raidPanel } from './ui/raid'
import { backupReminder, savesPanel } from './ui/saves'
import { saveBar } from './ui/saveBar'
import { Cloud, CloudHeld } from './persist/cloud'
import { joinGarages } from './persist/cloudCopy'
import { hasProgress } from './persist/save'
import { firstRunDue, openFirstRun } from './ui/firstRun'
import { listSlots } from './persist/slots'
import { moreTab, settingsPanel } from './ui/settings'
import { checkSupporter } from './persist/supporter'
import { applyHighlighter } from './ui/highlighter'
import { supporterLine } from './ui/supporterLine'
import { startScreen } from './ui/startScreen'
import { openShakedown } from './ui/shakedown'
import { shopPanel } from './ui/shop'
import { guardSliders } from './ui/sliderTouch'
import { makeTabs } from './ui/tabs'

const loading = bindLoadingScreen()
// Anonymous play counts (src/analytics.ts): only from bumpstop.longlight.games, never on itch, off when switched off.
startPlayCounts()
// ?fps=1: the frame rate in a corner. Only then is its code fetched.
if (new URLSearchParams(location.search).get('fps') === '1') void import('./ui/fpsNumber').then((m) => m.showFps(), () => undefined)
// Longlight Supporter perks (persist/supporter.ts): this phone's saved answer now, a fresh one when the service replies.
applyHighlighter()
void checkSupporter()
// Safari on the iPhone only shows a button's pressed look (`:active` in style.css)
// when the page listens for touches. This listener does nothing else.
document.addEventListener('touchstart', () => {}, { passive: true })
// Scrolling the page with a thumb on a slider never moves the slider.
guardSliders()

/** The studio credit line and version (a studio piece: Space Grotesk, plain link). */
function footer(): HTMLElement {
  const foot = el('footer', 'foot')
  const studio = el('a', 'studio', t('footer.studio'))
  studio.href = 'https://longlight.games/'
  foot.append('© 2026 Kelbo / ', studio, el('br'), `v${__GAME_VERSION__} · ${__BUILD_SHA__} · ${__BUILD_DATE__}`)
  return foot
}

/**
 * The loop: the game in four steps, for someone new. It folds away to one line
 * once a career is under way, so the career sits near the top of its tab
 * (Kelbo picked the polish pack, 1 December 2026); a tap opens it again.
 */
function loopPanel(help: HTMLElement): { element: HTMLElement; fold: HTMLDetailsElement } {
  const box = el('section', 'panel loop-panel')
  const fold = el('details', 'loop-fold')
  fold.open = true
  fold.append(el('summary', '', t('loop.title')))
  const list = el('ol', 'loop')
  const steps = [
    ['loop.build', 'loop.buildText'],
    ['loop.break', 'loop.breakText'],
    ['loop.tune', 'loop.tuneText'],
    ['loop.prove', 'loop.proveText'],
  ] as const
  for (const [name, text] of steps) {
    const li = el('li')
    li.append(el('strong', '', t(name)), el('span', '', t(text)))
    list.append(li)
  }
  // A way to the help for anyone new to suspension words.
  const pointer = el('p', 'small help-pointer', t('help.pointer'))
  const go = el('button', 'btn small-btn', t('help.toHelp'))
  go.type = 'button'
  go.addEventListener('click', () => reveal(help, { behavior: 'smooth', block: 'start' }))
  fold.append(list, pointer, go)
  box.append(fold)
  return { element: box, fold }
}

function gameScreen(app: HTMLElement, garage: Garage): void {
  const head = el('header', 'title')
  const h1 = el('h1')
  h1.append(el('span', 'hi', t('game.name')))
  head.append(el('p', 'kicker', t('preview.kicker')), h1, el('p', 'tagline', t('game.tagline')), supporterLine(false))
  const store = garage.store
  const reminder = backupReminder(garage)
  // The career goes first: it sets the bench (the build screen's truck and year) before the build screen draws.
  const help = helpPanel(store)
  const career = careerPanel(store, garage.career, help.showTerm)
  const loop = loopPanel(help.element)
  // Fold the loop away when a career starts, and open it again if the career ends.
  let hadCareer: boolean | null = null
  const foldLoop = () => {
    const has = career.events.state() !== null
    // The coached run teaches the loop too, so once it's been seen the way into a career isn't pushed a screen down.
    if (has !== hadCareer) loop.fold.open = !has && firstRunDue()
    hadCareer = has
  }
  foldLoop()
  career.events.listen(foldLoop)
  const cloud = garageCloud(garage)
  const settings = settingsPanel({ garage, cloud, dev: devPanel(), help: help.element })
  // The bottom tabs: one area of the game on screen at a time (Kelbo asked, 26 November 2026).
  const tabs = makeTabs(app, {
    career: [head, ...(reminder ? [reminder] : []), loop.element, career.element],
    build: [buildPanel(store, help.showTerm)],
    test: [shopPanel(store, garage.shop)],
    raid: [raidPanel(store, garage.raid, career.raid), contestPanel(store, career.events)],
    more: moreTab(
      settings,
      savesPanel(garage, cloud),
      [help.element, roadbookStrip(), el('p', 'note', t('preview.note'))],
    ),
  })
  app.append(footer(), tabs.bar, saveBar(garage, cloud))
  // The start screen opens over the tabs on every launch (Kelbo, 8 December 2026).
  // A new player's first Start is the coached run on the test track; the career opens after it.
  const show = (id: Parameters<typeof tabs.show>[0]) => {
    if (id === 'career' && !hasProgress(garage.current()) && firstRunDue()) {
      openFirstRun(app, () => {
        loop.fold.open = false
        tabs.show(id)
        career.element.scrollIntoView({ behavior: 'auto', block: 'start' })
      })
    } else tabs.show(id)
  }
  app.append(startScreen({ garage, cloud, show, settings, help: help.element, daily: (done) => openShakedown(app, done) }))
}

/**
 * Cloud backup (persist/cloud.ts): off until the player switches it on. One
 * copy holds all three slots (persist/cloudCopy.ts): the open garage as it
 * stands, the other slots as saved. It goes up a while after a save, and only
 * when something changed, and never while a slot can't be read here, because
 * it would go up as empty over the cloud's good copy. Its switch and cloud code are this phone's own key,
 * `bumpstop.cloud`, never in a save or a code.
 */
function garageCloud(garage: Garage): Cloud {
  const cloud = new Cloud({
    url: 'https://saves.longlight.games/v1/bumpstop/',
    key: 'bumpstop.cloud',
    async backup() {
      const views = await listSlots()
      if (views.some((v) => v.damaged)) throw new CloudHeld(views.some((v) => v.unread))
      const saves = views.map((v) => (v.slot === garage.slot ? garage.current() : v.save))
      return saves.some((s) => s && hasProgress(s)) ? joinGarages(saves.map((s) => (s && hasProgress(s) ? s : null))) : null
    },
  })
  garage.onStatus((s) => {
    if (s.kind === 'saved') cloud.soon()
  })
  return cloud
}

/**
 * A moment after the game is up, when the phone has nothing else to do, get
 * the 3D ready (`src/render/preload.ts`) so the first truck or run on screen
 * doesn't stall while it loads. Skipped when the phone asks to save data.
 */
function warmUp3d(cls: ClassId): void {
  const connection = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection
  if (connection?.saveData) return
  const go = () => {
    import('./render/preload').then((m) => m.preload3d(cls, benchPaint(cls).bodyYear)).catch(() => {
      // Only a head start: the views load what they need themselves.
    })
  }
  if ('requestIdleCallback' in window) window.requestIdleCallback(go, { timeout: 4000 })
  else globalThis.setTimeout(go, 1500)
}

async function boot(): Promise<void> {
  try {
    const app = document.getElementById('app')
    if (!app) throw new Error('No #app element')
    loading.progress(0.4)
    // Dev mode's switches (More tab) go in before the garage opens and the screens draw.
    applyDev()
    const garage = await openGarage()
    loading.progress(0.6)
    gameScreen(app, garage)
    loading.done()
    // src/analytics.ts: the start screen is up, and how long the load took.
    track('game_ready', { load_s: Math.round(performance.now() / 100) / 10 })
    warmUp3d(garage.store.cls())
    // Offline play (plan PR 12): a new version waits for the player, and the garage saves before it swaps in.
    startOffline(() => garage.flush())
  } catch (err) {
    console.error(err)
    loading.fail(t('boot.failed'), () => void reloadNewest())
  }
}

void boot()
