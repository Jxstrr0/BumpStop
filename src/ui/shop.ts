/**
 * The shop (plan PR 4): the rigs, run live, ending on the report.
 *
 * Pick a rig and start it. The sim runs a few hundred steps every frame
 * (`advanceLaps` / `advanceShaker`), so the screen shows the run as it
 * happens: the lap and its speed, each corner's oil, travel and wear, and a
 * live trace of the whole run so far, with the last run on this rig as a
 * faint dashed ghost. "Fast" plays it quicker, "Skip to the end" works it out
 * as fast as the phone can, and "Stop" ends it early.
 *
 * The run takes the whole page (Kelbo asked, 27 November 2026): the 3D view
 * fills the screen above the tabs, with the lap, the four corners and the
 * buttons laid over it. "Traces" drops back to the page, with the 3D view in
 * a box and the live trace under it; "Full page" goes back. The phone
 * remembers which (`fullPage.ts`). If the phone can't do 3D the run stays in
 * the page.
 *
 * When something breaks (or the run ends) the report appears underneath
 * (`report.ts`). Full page, the slow-motion replay keeps the screen first,
 * with what happened and a "See the report" button. The report's fix buttons
 * jump to the build screen, and a bar at the bottom of the screen brings the
 * player back to run it again.
 *
 * Each class and rig always drives the same road, so a re-run after a fix
 * shows exactly what the fix changed. The truck is copied when the run
 * starts: changing the build mid-run changes the next run, not this one.
 *
 * The next-raid test (v1.57) builds its lap from a raid (`raidTest.ts`): the
 * career's next one, or the one picked here in free play.
 *
 * Sound (plan PR 6): each frame hands what the truck felt to the sound
 * (`src/audio/sound.ts`), which plays the engine, the clatter, the hits and
 * the hiss, and the break when something lets go. Sound and Buzz switches
 * sit under the start button.
 *
 * Ghost trucks (Kelbo asked, 26 November 2026): on the two loops the run can
 * race a ghost, your best run there or a friend's (`ghostRace.ts`). The
 * ghost's own run is driven again step for step beside yours, shown as a
 * see-through truck in 3D, and the report says who lasted longer.
 *
 * The jump ramp (v1.22, Kelbo picked it, 27 November 2026) runs at true
 * speed, one jump a lap, and a line over the view gives each landing's
 * score. Since v1.28 (Kelbo asked for it smoother and more continuous) the
 * 3D shows the whole run as one unbroken shot and never stops for a replay:
 * each landing's moments are kept as it's scored, and the report's Watch
 * buttons replay them in slow motion. Its report is `jumpReport.ts`.
 */
import { heatShare } from '../audio/cues'
import { makeSound } from '../audio/sound'
import { CLASSES, type ClassId } from '../data/classes'
import { WARM_SHARE } from '../data/failures'
import { raidPlace } from '../data/places'
import { isFixedRig, RIGS, RIG_VIEW, SHAKER, SHOP_RIGS, VIEW_3D, type LapRigId, type Rig, type RigPiece, type ShopRigId } from '../data/rigs'
import { FREE_RAID_IDS, RAIDS, type Raid, type RaidId } from '../data/raids'
import { t, tf, type StringKey } from '../data/strings'
import { buildTruck, type BuiltTruck } from '../sim/build'
import { scopeOf, scoped, unscoped } from '../persist/ghost'
import { ghostFromRun } from '../sim/ghost'
import type { LandingScore } from '../sim/landing'
import { advanceLaps, lapLength, lapResult, rollOut, startLaps, takeFeel, type LapRun, type LapRunner, type RunHistory } from '../sim/laps'
import { raidTest, raidTestSeed, type RaidTest } from '../sim/raidTest'
import { advanceShaker, shakerSteps, startShaker, type ShakerPoint, type ShakerRunner } from '../sim/shaker'
import { fromCelsius, msToKmh } from '../sim/units'
import type { BuildStore } from './buildStore'
import { BAND_WORD, bandOf, ghostLegend, lineChart, shakerChart, type Band, type Series } from './charts'
import { el, num, reveal } from './dom'
import { FEEL, FIRST_RUN } from '../data/feel'
import type { BreakEvent } from '../sim/wear'
import { breakMoment, lastedMoment } from './breakFeel'
import { REPORT_EVENT, SHOP_EVENT, type ShopEvent } from './events'
import { jumpTo, type Jump } from './fixes'
import { readFullPage, writeFullPage } from './fullPage'
import { distanceText, ghostRace, raceText, type GhostPick } from './ghostRace'
import { jumpReport } from './jumpReport'
import { gradeChip, landingSummary } from './landingText'
import { keyMaxLaps, readGhost, type Ghost, type LapGhostRun } from './lastRun'
import { groundName } from './paceCheck'
import { lapReport, shakerReport } from './report'
import { posesBetween, rigView, type LandingClip } from './rigView'

/** The air in the shop's yard (K). The next-raid test runs in the raid's own instead. */
const AIR = fromCelsius(20)
const C0 = 273.15
const STEPS_PER_SECOND = 500

type LiveChannel = 'oil' | 'travel' | 'wear'
const LIVE_CHANNELS: readonly LiveChannel[] = ['oil', 'travel', 'wear']
const LIVE_LABEL: Record<LiveChannel, StringKey> = { oil: 'live.oil', travel: 'live.travel', wear: 'live.wear' }
const LIVE_TITLE: Record<LiveChannel, StringKey> = { oil: 'live.chOil', travel: 'live.chTravel', wear: 'live.chWear' }


/** What the shop needs from the garage: the saved ghosts, and who to tell when one changes. */
export interface ShopSaves {
  ghosts: Record<string, unknown>
  onGhosts(ghosts: Record<string, unknown>): void
  /**
   * Where runs are filed: '' in free play, the career's own scope in a career
   * (`careerScope`), so free play's last runs and best ghosts stay out of it.
   */
  scope?(): string
  /** The career's next raid, or null in free play: what the next-raid test drives. */
  nextRaid?(): Raid | null
}


/** A ghost truck racing this run: the ghost, its truck, and its own run driven step for step with yours. */
interface Race {
  pick: GhostPick
  truck: BuiltTruck
  runner: LapRunner
  /** What the race line says now, so it only changes when something happens. */
  said: string
}

type Active =
  | {
      kind: 'laps'
      rig: LapRigId
      /** The raid being tested for, on the next-raid test. */
      test: RaidTest | null
      cls: ClassId
      truck: BuiltTruck
      runner: LapRunner
      /** Outside air (K). */
      air: number
      ghost: LapGhostRun | null
      race: Race | null
      /** The jump ramp: landings already shown, and each one's moments for its replay, by jump number. */
      shown: number
      clips: Map<number, LandingClip>
    }
  | { kind: 'shaker'; cls: ClassId; truck: BuiltTruck; runner: ShakerRunner; ghost: ShakerPoint[] | null; total: number; taken: number }

/** Each class and rig drives its own road, the same every run, so a re-run shows exactly what a fix changed. */
function seedFor(cls: ClassId, rig: ShopRigId): number {
  return (CLASSES.findIndex((c) => c.id === cls) + 1) * 100 + SHOP_RIGS.indexOf(rig) + 1
}

/** Steps one lap takes at this lap's speed. */
function lapSteps(r: LapRunner): number {
  return r.rig.pieces.reduce((sum: number, piece: RigPiece) => sum + piece.length / (r.lapSpeed * piece.pace), 0) * STEPS_PER_SECOND
}

/** The live trace a rig opens on: oil for the ladder, wear for the torture loop, travel for the jump ramp. */
function defaultChannel(rig: ShopRigId): LiveChannel {
  return rig === 'tortureLoop' ? 'wear' : rig === 'jumpRig' ? 'travel' : 'oil'
}

function reducedMotion(): boolean {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

/** A corner's worst damage across its parts (0 to 1). */
function cornerWear(r: LapRunner, i: number): number {
  const w = r.run.w
  return Math.max(w.bottoming[i]!.damage, w.mount[i]!.damage, w.axle[i]!.damage, w.tire[i]!.damage)
}

/** The panel's handles, for a page that has it to itself. */
export interface CoachRun {
  begin(): void
  stop(): void
  fast(): void
  /** The page is closing for good: stop, and give back the 3D scene and the sound player. */
  dispose(): void
}

/** The coached first run (firstRun.ts) and the daily (shakedown.ts) drive this panel themselves: full page, their own words and buttons, nothing saved. */
export interface Coach {
  /** The daily's own road, in place of the panel's rig. */
  course?: { rig: Rig; seed: number; airC: number }
  /** Leave Fast and Skip to the end on screen. */
  controls?: boolean
  /** What the coach is saying, under the lap line. */
  line: HTMLElement
  /** Called once with the panel's own handles. */
  ready(run: CoachRun): void
  /** This phone can't draw the 3D view. */
  failed(): void
  /** Every frame: the lap, how near the worst corner is to its red line (1 = there), and the metres driven. */
  frame(lap: number, heat: number, distance: number): void
  /** The run is over: what broke (or nothing), on which lap, and the run itself. Returns the words and the button for the end bar. */
  ended(broken: BreakEvent | null, lap: number, run: LapRun): { words: string; button: HTMLElement }
}

export function shopPanel(store: BuildStore, saves?: ShopSaves, coach?: Coach): HTMLElement {
  const box = el('section', 'panel shop')
  box.id = 'shop'
  box.append(el('h2', '', t('shop.title')), el('p', 'lead', t('shop.lead')))

  const ghosts = new Map<string, Ghost>()
  const scope = () => saves?.scope?.() ?? ''
  // The last run on a rig, filed under the career's scope in a career (Kelbo's playtest: free play's runs leaked in).
  const ghostKey = (cls: ClassId, rig: ShopRigId) => scoped(scope(), `${cls}:${rig}`)
  // Last-run lines from the saved garage, only for a class and rig that exist, in free play or a career.
  const runKeys = new Set(CLASSES.flatMap((c) => SHOP_RIGS.map((r) => `${c.id}:${r}`)))
  for (const [key, raw] of Object.entries(saves?.ghosts ?? {})) {
    if (!runKeys.has(unscoped(key))) continue
    const g = readGhost(raw, keyMaxLaps(key))
    if (g) ghosts.set(key, g)
  }
  // The ghost trucks (best runs and friends' ghosts) are kept beside the last-run lines, under their own keys.
  // Only free play's and this career's are kept: an old career's runs go when a new one starts in the slot.
  const ghostsChanged = () => {
    const all = { ...Object.fromEntries(ghosts), ...race.stored() }
    const here = scope()
    saves?.onGhosts(Object.fromEntries(Object.entries(all).filter(([key]) => scopeOf(key) === '' || scopeOf(key) === here)))
  }
  const race = ghostRace({
    saved: saves?.ghosts ?? {},
    scope,
    onChange: () => ghostsChanged(),
    onFriend(g) {
      // Put the friend's class and loop on the bench, if nothing's running and the career allows the class.
      if (active) return
      store.setClass(g.cls)
      if (store.cls() !== g.cls) return
      rig = g.rig
      channel = defaultChannel(g.rig)
      reset()
    },
  })
  let rig: ShopRigId = 'washboardLadder'
  /** The raid the next-raid test drives in free play; in a career it's always the next one. */
  let freeRaid: RaidId = FREE_RAID_IDS[0]!
  const testRaid = (): Raid => saves?.nextRaid?.() ?? RAIDS[freeRaid]
  let active: Active | null = null
  let raf = 0
  let last = 0
  let carry = 0
  let fast = false
  let skipping = false
  let channel: LiveChannel = 'oil'
  let lastChartDraw = 0
  let lastChartSamples = -1
  /** The run takes the whole page (the player's pick, remembered), not a box in the page. */
  let full = coach ? true : readFullPage()
  // The end bar waits a beat after a break or a full run, so the moment is seen first.
  let holding = 0
  // One warning a run, the first time a corner gets near its limit.
  let warned = false
  // The coached run waits for the 3D view to load, so nothing breaks unseen.
  let waitUntil = 0
  /** A full-page run has ended and its replay still has the screen; the report waits under it. */
  let ended = false

  // --- Picking a rig ---
  const testing = el('p', 'small testing')
  const rigRow = el('div', 'btn-row')
  const rigButtons = SHOP_RIGS.map((id) => {
    const b = el('button', 'btn', t(`rig.${id}` as StringKey))
    b.type = 'button'
    b.addEventListener('click', () => {
      if (active) return
      rig = id
      channel = defaultChannel(id)
      reset()
    })
    rigRow.append(b)
    return { id, b }
  })
  const rigText = el('p', 'small rig-text')
  const raidRow = el('div', 'btn-row chip-row')
  raidRow.setAttribute('role', 'group')
  raidRow.setAttribute('aria-label', t('raidTest.pick'))
  const raidButtons = FREE_RAID_IDS.map((id) => {
    const b = el('button', 'btn chip-btn', t(RAIDS[id].name))
    b.type = 'button'
    b.addEventListener('click', () => {
      if (active) return
      freeRaid = id
      reset()
    })
    raidRow.append(b)
    return { id, b }
  })
  const lastLine = el('p', 'small')
  const start = el('button', 'btn start-btn')
  start.type = 'button'
  start.addEventListener('click', () => begin())

  // --- Sound and buzz switches ---
  const sound = makeSound()
  const soundRow = el('div', 'btn-row chip-row sound-row')
  const toggle = (label: StringKey, on: () => boolean, set: (on: boolean) => void) => {
    const b = el('button', 'btn chip-btn')
    b.type = 'button'
    const show = () => {
      b.textContent = tf(on() ? 'sound.on' : 'sound.off', { what: t(label) })
      b.setAttribute('aria-pressed', String(on()))
    }
    b.addEventListener('click', () => {
      set(!on())
      show()
    })
    show()
    soundRow.append(b)
  }
  if (sound.canPlay) toggle('sound.sound', sound.soundOn, sound.setSound)
  if (sound.canBuzz) toggle('sound.buzz', sound.buzzOn, sound.setBuzz)

  // --- The live view ---
  const live = el('div', 'live')
  live.hidden = true
  const liveHead = el('p', 'live-head')
  // Full page or in the page with the traces: one button swaps between them.
  const sizeBtn = el('button', 'btn chip-btn size-btn')
  sizeBtn.type = 'button'
  sizeBtn.addEventListener('click', () => {
    full = !full
    writeFullPage(full)
    layout()
    if (!full) live.scrollIntoView({ behavior: 'auto', block: 'start' })
  })
  const liveTop = el('div', 'live-top')
  liveTop.append(liveHead, sizeBtn)
  const progress = el('div', 'live-progress')
  progress.setAttribute('role', 'progressbar')
  progress.setAttribute('aria-valuemin', '0')
  progress.setAttribute('aria-valuemax', '100')
  const progressFill = el('div', 'live-fill')
  progress.append(progressFill)

  const corners = el('div', 'corners')
  const cornerCells = [0, 1, 2, 3].map((i) => {
    const cell = el('div', 'corner')
    const name = el('span', 'corner-name', t(`cornerName.${i}` as StringKey))
    const oil = el('span', 'corner-oil')
    const chip = el('span', 'chip cool')
    const travel = el('span', 'corner-line')
    const wear = el('span', 'corner-line')
    cell.append(name, oil, chip, travel, wear)
    corners.append(cell)
    return { cell, oil, chip, travel, wear }
  })
  const frameLine = el('p', 'small frame-line')

  const channelRow = el('div', 'btn-row chip-row')
  const channelButtons = LIVE_CHANNELS.map((ch) => {
    const b = el('button', 'btn chip-btn', t(LIVE_LABEL[ch]))
    b.type = 'button'
    b.addEventListener('click', () => {
      channel = ch
      lastChartSamples = -1
      drawLive(true)
    })
    channelRow.append(b)
    return { ch, b }
  })
  const chartTitle = el('h3', 'sim-chart-title')
  const chartHolder = el('div', 'sim-chart')
  const legendHolder = el('div')
  const ghostNote = el('p', 'small')
  const raceLine = el('p', 'small race-line')
  raceLine.setAttribute('aria-live', 'polite')
  // The jump ramp: the last landing's score and what happened.
  const landingLine = el('p', 'small landing-line')
  landingLine.setAttribute('aria-live', 'polite')

  const controls = el('div', 'btn-row controls')
  const fastBtn = el('button', 'btn', t('shop.fast'))
  fastBtn.type = 'button'
  fastBtn.setAttribute('aria-pressed', 'false')
  fastBtn.addEventListener('click', () => {
    fast = !fast
    fastBtn.setAttribute('aria-pressed', String(fast))
  })
  const skipBtn = el('button', 'btn', t('shop.skip'))
  skipBtn.type = 'button'
  skipBtn.addEventListener('click', () => {
    skipping = true
    skipBtn.disabled = true
    fastBtn.disabled = true
  })
  const stopBtn = el('button', 'btn', t('shop.stop'))
  stopBtn.type = 'button'
  stopBtn.addEventListener('click', () => finish(true))
  controls.append(fastBtn, skipBtn, stopBtn)

  // What a full-page run shows when it ends, over the replay: what happened, and the way to the report.
  const endBar = el('div', 'end-bar')
  endBar.hidden = true
  const endHead = el('p', 'end-head')
  const seeReport = el('button', 'btn end-report', t('shop.seeReport'))
  seeReport.type = 'button'
  seeReport.addEventListener('click', () => openReport())
  const endAgain = el('button', 'btn', t('report.runAgain'))
  endAgain.type = 'button'
  endAgain.addEventListener('click', () => begin())
  const endRow = el('div', 'btn-row controls')
  endRow.append(seeReport, endAgain)
  endBar.append(endHead, endRow)

  // The 3D view of the run (plan PR 5). It moves into the report when the run ends, so the slow-motion replay is in sight.
  // If the phone can't do 3D there's nothing to fill the page with: back to the traces.
  const view3d = rigView(() => {
    coach?.failed()
    layout()
    if (active) live.scrollIntoView({ behavior: 'auto', block: 'start' })
  })
  // The numbers laid over the 3D view when it's full page; in the page they sit under it as before.
  const hud = el('div', 'live-hud')
  const headBox = el('div', 'live-headbox')
  headBox.append(liveTop, progress, frameLine, landingLine, raceLine)
  if (coach) {
    headBox.append(coach.line)
    controls.replaceChildren(...(coach.controls ? [fastBtn, skipBtn] : []))
  }
  hud.append(headBox, corners)
  const traces = el('div', 'traces')
  traces.append(channelRow, chartTitle, chartHolder, legendHolder, ghostNote)
  live.append(view3d.element, hud, traces, controls, endBar)
  const reportHolder = el('div', 'report-holder')

  /** Full page or in the page: only while a run (or its replay) has the 3D view, and only if the phone can draw it. */
  function layout(): void {
    const on = full && (active !== null || ended) && view3d.works()
    live.classList.toggle('full', on)
    // The swap button is for a run in progress; afterwards "See the report" is the way out.
    sizeBtn.hidden = active === null || !view3d.works() || coach !== undefined
    sizeBtn.textContent = t(on ? 'shop.traces' : 'shop.fullPage')
    endBar.hidden = !((on || coach) && ended) || holding !== 0
  }

  function endHold(): void {
    window.clearTimeout(holding)
    holding = 0
  }

  /** From the full-page replay to the report: the 3D view moves under its heading, as it does in the page. */
  function openReport(): void {
    ended = false
    layout()
    const report = reportHolder.firstElementChild
    const head = report?.querySelector<HTMLElement>('.report-head')
    head?.after(view3d.element)
    head?.focus({ preventScroll: true })
    // Scroll on the next frame: leaving full page lets go of the held page (tabs.ts watches for the change),
    // and until then the page can't scroll, so the report stayed 1,300 px down (playtest of 1 Dec 2026, finding 43).
    requestAnimationFrame(() => report?.scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth', block: 'start' }))
  }

  // The guide's "Show me" points at the report, so the replay over it steps aside.
  if (!coach) {
    document.addEventListener(REPORT_EVENT, () => {
      if (!ended) return
      endHold()
      openReport()
    })
  }

  // --- The bar that brings the player back after a fix jump ---
  const rerun = el('div', 'rerun-bar')
  rerun.hidden = true
  const rerunGo = el('button', 'btn rerun-go')
  rerunGo.type = 'button'
  const rerunClose = el('button', 'btn rerun-close', '×')
  rerunClose.type = 'button'
  rerunClose.setAttribute('aria-label', t('rerun.close'))
  rerun.append(rerunGo, rerunClose)
  rerunClose.addEventListener('click', () => {
    rerun.hidden = true
  })
  rerunGo.addEventListener('click', () => {
    rerun.hidden = true
    // begin() scrolls the run into view.
    begin()
  })
  // Once the shop is back on screen the bar isn't needed.
  if ('IntersectionObserver' in window) {
    new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) rerun.hidden = true
    }, { threshold: 0.35 }).observe(start)
  }

  function onFix(jump: Jump): void {
    if (!jumpTo(jump)) return
    // The first-job guide (plan PR 11b) listens for this.
    document.dispatchEvent(new CustomEvent<ShopEvent>(SHOP_EVENT, { detail: { kind: 'fix', cls: store.cls(), rig } }))
    rerunGo.textContent = tf('rerun.go', { rig: t(`rig.${rig}` as StringKey).toLowerCase() })
    // It sits in the Build tab's page, so it goes out of the way on the other tabs.
    document.getElementById('tab-build')?.append(rerun)
    // Let the scroll start before the bar appears, so the observer doesn't hide it straight away.
    window.setTimeout(() => {
      rerun.hidden = false
    }, 600)
  }

  /** The last run on this rig, if there is one to compare with: a next-raid test only compares with one for the same raid. */
  function lastRun(): Ghost | null {
    const g = ghosts.get(ghostKey(store.cls(), rig)) ?? null
    return rig === 'raidTest' && g?.kind === 'laps' && (g.raid !== testRaid().id || g.route !== testRaid().route) ? null : g
  }

  function lastRunText(): string {
    const g = lastRun()
    if (g?.kind !== 'laps') return ''
    if (g.broken) return tf('report.lastBroke', { what: t(`fail.${g.broken.kind}` as StringKey), lap: String(g.brokenLap), speed: num(msToKmh(g.lastSpeed)) })
    return g.stopped ? tf('report.lastStopped', { lap: String(g.laps) }) : tf('report.lastLasted', { laps: String(g.laps) })
  }

  /** Back to the start: no run, no report. */
  function reset(): void {
    cancelAnimationFrame(raf)
    endHold()
    sound.stop()
    active = null
    ended = false
    live.hidden = true
    view3d.reset()
    reportHolder.replaceChildren()
    layout()
    sync()
  }

  function sync(): void {
    const cls = CLASSES.find((c) => c.id === store.cls())!
    testing.textContent = tf('build.testing', { cls: t(cls.name) })
    for (const { id, b } of rigButtons) {
      b.setAttribute('aria-pressed', String(id === rig))
      b.disabled = active !== null
    }
    if (rig === 'raidTest') {
      const test = raidTest(testRaid(), store.cls())
      rigText.textContent = tf('rig.raidTestText', { raid: t(test.raid.name), grounds: test.grounds.map(groundName).join(', '), air: num(test.airC) })
    } else rigText.textContent = t(`rig.${rig}Text` as StringKey)
    raidRow.hidden = rig !== 'raidTest' || !!saves?.nextRaid?.()
    for (const { id, b } of raidButtons) {
      b.setAttribute('aria-pressed', String(id === freeRaid))
      b.disabled = active !== null
    }
    lastLine.textContent = lastRunText()
    start.textContent = t(rig === 'shaker' ? 'shop.startShaker' : 'shop.start')
    start.disabled = active !== null
    race.sync(store.cls(), rig, active !== null)
    for (const { ch, b } of channelButtons) b.setAttribute('aria-pressed', String(ch === channel))
  }

  function begin(): void {
    cancelAnimationFrame(raf)
    // Every way in here is a tap, which is when browsers let sound start.
    sound.wake()
    const cls = store.cls()
    const truck = store.truck()
    const ghost = lastRun()
    if (rig === 'shaker') {
      const runner = startShaker(truck.ride, AIR, VIEW_3D.poseSeconds)
      active = { kind: 'shaker', cls, truck, runner, ghost: ghost?.kind === 'shaker' ? ghost.points : null, total: shakerSteps(runner), taken: 0 }
      sound.startShaker(truck.build.parts.engine, cls)
    } else {
      const test = isFixedRig(rig) ? null : raidTest(testRaid(), cls)
      const own = coach?.course
      const course = own?.rig ?? (isFixedRig(rig) ? RIGS[rig] : test!.rig)
      const seed = own?.seed ?? (test ? raidTestSeed(test.raid.id, cls) : seedFor(cls, rig))
      const air = own ? fromCelsius(own.airC) : test ? fromCelsius(test.airC) : AIR
      const runner = startLaps(truck.ride, truck.wear, course, seed, { airTemp: air, poses: VIEW_3D.poseSeconds })
      // The ghost drives the very same road from the same start, so step for step it's exactly where its run was.
      const pick = isFixedRig(rig) ? race.pick(cls, rig) : null
      let rival: Race | null = null
      if (pick) {
        const ghostTruck = buildTruck(pick.ghost.build)
        const ghostRunner = startLaps(ghostTruck.ride, ghostTruck.wear, course, seed, { airTemp: air, poses: VIEW_3D.poseSeconds, trace: false })
        rival = { pick, truck: ghostTruck, runner: ghostRunner, said: '' }
      }
      active = { kind: 'laps', rig, test, cls, truck, runner, air, ghost: ghost?.kind === 'laps' ? ghost : null, race: rival, shown: 0, clips: new Map() }
      sound.startLaps(truck.build.parts.engine, cls)
    }
    fast = false
    skipping = false
    carry = 0
    warned = false
    endHold()
    fastBtn.disabled = false
    skipBtn.disabled = false
    fastBtn.setAttribute('aria-pressed', 'false')
    controls.hidden = coach !== undefined && !coach.controls
    ended = false
    rerun.hidden = true
    reportHolder.replaceChildren()
    const laps = active.kind === 'laps'
    for (const n of [corners, frameLine, channelRow]) n.hidden = !laps
    if (coach) frameLine.hidden = true
    ghostNote.textContent = active.ghost ? t('shop.ghostNote') : ''
    raceLine.textContent = ''
    landingLine.replaceChildren()
    landingLine.hidden = !(active.kind === 'laps' && active.rig === 'jumpRig')
    live.prepend(view3d.element)
    if (active.kind === 'laps') {
      const r = active.race
      const ghostRun = r ? { truck: r.truck, log: r.runner.poses!, broken: () => r.runner.run.w.broken } : null
      view3d.begin({ truck, road: active.runner.road, log: active.runner.poses!, ghost: ghostRun, trueSpeed: active.rig === 'jumpRig', ...(active.test ? { place: raidPlace(active.test.raid, active.test.stage) } : {}) })
    } else {
      const sr = active.runner
      view3d.begin({ truck, road: null, log: sr.poses!, beat: () => sr.freqs[Math.min(sr.index, sr.freqs.length - 1)] as number })
    }
    live.hidden = false
    layout()
    lastChartSamples = -1
    sync()
    drawLive(true)
    // Bring the run into view: on a phone the start button sits low, so the 3D view
    // would start below the fold. The Fast, Skip and Stop buttons are pinned to the
    // bottom of the screen while the run is on (.controls in style.css). Full page
    // the run already has the screen; this still brings up the Test tab.
    reveal(live, { behavior: reducedMotion() ? 'auto' : 'smooth', block: 'start' })
    last = performance.now()
    waitUntil = coach ? last + FIRST_RUN.waitMs : 0
    raf = requestAnimationFrame(tick)
  }

  function tick(now: number): void {
    const a = active
    if (!a) return
    // A long pause (the tab was hidden) shouldn't jump the run ahead.
    const dt = Math.min(0.1, (now - last) / 1000)
    last = now
    if (now < waitUntil && view3d.element.dataset.state === 'loading') {
      raf = requestAnimationFrame(tick)
      return
    }
    waitUntil = 0
    if (skipping) {
      const until = performance.now() + RIG_VIEW.skipBudgetMs
      while (!a.runner.done && performance.now() < until) step(a, 2000)
    } else {
      // The jump ramp plays at true speed, so the jump in 3D is the jump as it happened.
      const perSecond =
        a.kind === 'laps' ? (a.rig === 'jumpRig' ? STEPS_PER_SECOND : lapSteps(a.runner) / RIG_VIEW.secondsPerLap) : a.total / RIG_VIEW.shakerSeconds
      carry += perSecond * dt * (fast ? RIG_VIEW.fastFactor : 1)
      const n = Math.floor(carry)
      carry -= n
      step(a, n)
    }
    if (a.kind === 'laps') landed(a)
    hear(a, dt)
    drawLive(false)
    if (a.runner.done) finish(false)
    else raf = requestAnimationFrame(tick)
  }

  /** The jump ramp: a new landing has been scored. Say so over the view; the run carries straight on. */
  function landed(a: Extract<Active, { kind: 'laps' }>): void {
    const all = a.runner.landings
    if (all.length <= a.shown) return
    a.shown = all.length
    const score = all[all.length - 1]!
    landingLine.replaceChildren(gradeChip(score), ' ', tf('jump.liveLast', { n: String(score.lap), speed: num(msToKmh(score.speed)), score: String(score.score), what: landingSummary(score) }))
  }

  /** Tell the sound what the truck did this frame. */
  function hear(a: Active, dt: number): void {
    if (a.kind === 'shaker') {
      const r = a.runner
      const beat = r.freqs[Math.min(r.index, r.freqs.length - 1)] as number
      const latest = r.points[r.points.length - 1]
      sound.shakerFrame(dt, beat, latest ? Math.max(...latest.wheel) : 1, SHAKER.minFreq, SHAKER.maxFreq)
      return
    }
    const r = a.runner
    const piece = r.rig.pieces[r.piece] as RigPiece
    const ride = a.truck.ride
    let heat = -Infinity
    for (let i = 0; i < 4; i++) {
      const damper = (i < 2 ? ride.front : ride.rear).damper
      heat = Math.max(heat, heatShare(r.s.oilTemp[i] as number, damper.warmFrom, damper.redLine))
    }
    sound.lapFrame({
      realDt: dt,
      skipping,
      feel: takeFeel(r),
      ground: piece.ground,
      speed: r.lapSpeed * piece.pace,
      heat,
      heatCapacity: ride.front.damper.heatCapacity,
    })
  }

  function step(a: Active, n: number): void {
    if (a.kind === 'laps') {
      // The jump ramp goes in short bites, so each landing's moments are still in the pose log when it's scored.
      const bite = a.rig === 'jumpRig' ? STEPS_PER_SECOND / 2 : n
      for (let left = n; left > 0 && !a.runner.done; left -= bite) {
        const taken = advanceLaps(a.runner, Math.min(bite, left))
        // The ghost takes exactly as many steps, so the two stay side by side in time.
        if (a.race && !a.race.runner.done) advanceLaps(a.race.runner, taken)
        if (a.rig === 'jumpRig') keepLandings(a)
      }
    } else a.taken += advanceShaker(a.runner, n)
  }

  /** The jump ramp: keep the moments of any landing just scored, from just before take-off, for its replay after the run. */
  function keepLandings(a: Extract<Active, { kind: 'laps' }>): void {
    for (const l of a.runner.landings) {
      if (a.clips.has(l.lap)) continue
      const from = l.from - VIEW_3D.landingBefore
      const g = a.race?.runner.poses
      a.clips.set(l.lap, { mine: posesBetween(a.runner.poses!, from, l.to), ghost: g ? posesBetween(g, from, l.to) : null })
    }
  }

  /** The line under the chart while racing a ghost: who it is, and what happened to it. */
  function drawRace(a: Extract<Active, { kind: 'laps' }>): void {
    const r = a.race
    if (!r) return
    const g = r.runner
    const broke = g.run.w.broken
    const who = t(r.pick.source === 'best' ? 'ghost.whoBest' : 'ghost.whoFriend')
    let text: string
    if (broke) text = tf('ghost.liveBroke', { who, what: t(`fail.${broke.kind}` as StringKey).toLowerCase(), lap: String(g.laps.length) })
    else if (g.done) text = tf('ghost.liveLasted', { who })
    else text = tf('ghost.liveRacing', { who })
    if (text !== r.said) {
      r.said = text
      raceLine.textContent = text
    }
  }

  function drawLive(force: boolean): void {
    const a = active
    if (!a) return
    if (a.kind === 'shaker') {
      const r = a.runner
      const freq = r.freqs[Math.min(r.index, r.freqs.length - 1)] as number
      liveHead.textContent = tf('live.shaking', { hz: num(freq, 1) })
      setProgress(a.taken / a.total, 'live.shakerProgress')
      if (force || r.points.length !== lastChartSamples) {
        lastChartSamples = r.points.length
        chartTitle.textContent = t('shaker.title')
        chartHolder.replaceChildren(shakerChart(series(r.points), a.ghost ? series(a.ghost) : null, SHAKER.minFreq, SHAKER.maxFreq,
          tf('shaker.alt', { min: num(SHAKER.minFreq, 1), max: num(SHAKER.maxFreq) })))
        legendHolder.replaceChildren(el('p', 'axis', t('shaker.axis')))
      }
      return
    }
    const r = a.runner
    const piece = r.rig.pieces[r.piece] as RigPiece
    liveHead.textContent = a.rig === 'jumpRig'
      ? tf('jump.live', { n: String(r.lap), total: String(r.rig.maxLaps), speed: num(msToKmh(r.lapSpeed)) })
      : tf('live.lap', { lap: String(r.lap), speed: num(msToKmh(r.lapSpeed)), ground: t(`ground.${piece.ground}` as StringKey) })
    setProgress((r.run.w.distance - r.lapStart) / lapLength(r.rig), 'live.progress')

    const ride = a.truck.ride
    let hottest = 0
    for (let i = 0; i < 4; i++) {
      const axle = i < 2 ? ride.front : ride.rear
      const c = cornerCells[i]!
      const oil = (r.s.oilTemp[i] as number) - C0
      const band = bandOf(oil, axle.damper.warmFrom - C0, axle.damper.redLine - C0)
      c.oil.textContent = `${num(oil)} °C`
      setChip(c.chip, band)
      // Each corner's own travel: a load off to one side leaves the low side less (weight and balance).
      const bump = a.truck.balance.corners[i]?.bumpTravel ?? axle.bumpTravel
      const travel = (r.stats.peakCompression[i] as number) / bump
      c.travel.textContent = tf('live.cornerTravel', { pct: num(Math.max(0, travel) * 100) })
      c.travel.className = `corner-line ${bandOf(travel, 1 - axle.bumpStopLength / bump, 1)}-text`
      const wear = cornerWear(r, i)
      c.wear.textContent = tf('live.cornerWear', { pct: num(wear * 100) })
      c.wear.className = `corner-line ${bandOf(wear, WARM_SHARE, 1)}-text`
      c.cell.dataset.band = band
      const near = Math.max(heatShare(r.s.oilTemp[i] as number, axle.damper.warmFrom, axle.damper.redLine), wear)
      c.cell.toggleAttribute('data-near', near >= FEEL.nearShare)
      if (near >= FEEL.nearShare && near < 1 && !warned && !skipping && !force) {
        warned = true
        sound.warn()
      }
      hottest = Math.max(hottest, near)
    }
    coach?.frame(r.lap, hottest, r.run.w.distance)
    frameLine.textContent = tf('live.frame', { pct: num(Math.max(...r.run.w.frame.map((f) => f.damage)) * 100) })
    drawRace(a)

    // The chart only needs redrawing when there's a new sample, and not more than a few times a second.
    const now = performance.now()
    const samples = r.history.distance.length
    if (force || (samples !== lastChartSamples && now - lastChartDraw > 150) || r.done) {
      lastChartSamples = samples
      lastChartDraw = now
      drawLapChart(a)
    }
  }

  function drawLapChart(a: Extract<Active, { kind: 'laps' }>): void {
    for (const { ch, b } of channelButtons) b.setAttribute('aria-pressed', String(ch === channel))
    const r = a.runner
    const ride = a.truck.ride
    const h = r.history
    const pick = (hist: RunHistory): Series => {
      const ys = channel === 'oil' ? hist.oil.map((k) => k - C0) : channel === 'travel' ? hist.travel.map((v) => v * 100) : hist.wear.map((v) => v * 100)
      return { x: hist.distance, y: ys }
    }
    const lines =
      channel === 'oil'
        ? { warm: ride.front.damper.warmFrom - C0, limit: ride.front.damper.redLine - C0, include: [a.air - C0] }
        : channel === 'travel'
          ? { warm: Math.min(...[ride.front, ride.rear].map((x) => (1 - x.bumpStopLength / x.bumpTravel) * 100)), limit: 100, include: [0] }
          : { warm: WARM_SHARE * 100, limit: 100, include: [0] }
    const now = pick(h)
    const ghost = a.ghost ? pick(a.ghost.history) : null
    const lapLen = lapLength(r.rig)
    const xMax = Math.max(lapLen, h.distance[h.distance.length - 1] ?? 0, ghost?.x[ghost.x.length - 1] ?? 0)
    // A tick at the start of each lap, labelled with its number; every other one if they'd crowd.
    const every = (lapLen / xMax) * 290 < 16 ? 2 : 1
    const starts = [0, ...r.laps.map((l) => l.endDistance)]
    // Never count past what this rig can run, whatever the ghost says.
    const total = Math.min(Math.max(r.lap, a.ghost?.laps ?? 0), r.rig.maxLaps)
    const xTicks: { x: number; label: string }[] = []
    for (let lap = 1; lap <= total; lap++) {
      const x = starts[lap - 1] ?? (lap - 1) * lapLen
      if ((lap - 1) % every === 0 && x < xMax * 0.88) xTicks.push({ x, label: String(lap) })
    }
    const value = now.y[now.y.length - 1] ?? 0
    chartTitle.textContent = t(LIVE_TITLE[channel])
    const chart = lineChart({
      series: now,
      ghost,
      warm: lines.warm,
      limit: lines.limit,
      xMin: 0,
      xMax,
      xTicks,
      xLabel: t('live.axis'),
      yInclude: lines.include,
      alt: tf('live.alt', { channel: t(LIVE_TITLE[channel]).toLowerCase(), value: `${num(value)} · ${BAND_WORD[bandOf(value, lines.warm, lines.limit)]}` }),
    })
    chartHolder.replaceChildren(chart.svg)
    legendHolder.replaceChildren(...[ghostLegend(ghost !== null)].filter((n): n is SVGSVGElement => n !== null))
  }

  function setProgress(share: number, label: StringKey): void {
    const pct = Math.max(0, Math.min(1, share)) * 100
    progressFill.style.width = `${pct}%`
    progress.setAttribute('aria-valuenow', String(Math.round(pct)))
    progress.setAttribute('aria-label', t(label))
  }

  function setChip(chip: HTMLElement, band: Band): void {
    chip.className = `chip ${band}`
    chip.textContent = BAND_WORD[band]
  }

  function series(points: readonly ShakerPoint[]) {
    return {
      freq: points.map((p) => p.freq),
      body: points.map((p) => Math.max(...p.body)),
      wheel: points.map((p) => Math.max(...p.wheel)),
    }
  }

  function finish(stopped: boolean): void {
    cancelAnimationFrame(raf)
    const a = active
    if (!a) return
    active = null
    controls.hidden = true
    if (a.kind === 'laps' && a.runner.run.w.broken && !stopped) sound.broke(a.runner.run.w.broken.kind)
    else sound.stop()
    drawLive(true)
    const ctx = { rig, cls: a.cls, truck: a.truck, year: store.rules().year, onFix, onRunAgain: () => begin() }
    let report: HTMLElement
    if (a.kind === 'shaker') {
      report = shakerReport(a.runner.points, a.ghost, ctx)
      if (!stopped && a.runner.points.length > 0) ghosts.set(ghostKey(a.cls, 'shaker'), { kind: 'shaker', points: a.runner.points })
    } else {
      const run = lapResult(a.runner)
      const rival = a.race ? { who: t(a.race.pick.source === 'best' ? 'ghost.whoBest' : 'ghost.whoFriend'), landings: a.race.runner.landings } : null
      // Each landing's Watch button replays it in the 3D view above, and brings the view up to see it.
      const watch = (score: LandingScore): boolean => {
        const clip = a.clips.get(score.lap)
        if (!clip || !view3d.replay(score, clip)) return false
        reveal(view3d.element, { behavior: reducedMotion() ? 'auto' : 'smooth', block: 'start' })
        return true
      }
      report =
        a.rig === 'jumpRig'
          ? jumpReport(run, stopped, a.ghost, ctx, rival, view3d.works() && a.clips.size > 0 ? watch : null)
          : lapReport(run, stopped, a.ghost, { ...ctx, test: a.test })
      if (!stopped && !coach && isFixedRig(a.rig)) raceVerdict(report, a, ghostFromRun(a.cls, a.rig, a.truck.build, run))
      const lastLap = run.laps[run.laps.length - 1]
      ghosts.set(ghostKey(a.cls, a.rig), {
        kind: 'laps',
        broken: run.broken,
        brokenLap: run.brokenLap,
        laps: run.laps.length,
        lastSpeed: lastLap?.speed ?? 0,
        stopped,
        trace: run.trace,
        history: run.history,
        ...(a.test ? { raid: a.test.raid.id, ...(a.test.raid.route === undefined ? {} : { route: a.test.raid.route }) } : {}),
        ...(run.landings.length > 0 ? { landings: run.landings.map((l) => l.score) } : {}),
      })
    }
    ghostsChanged()
    // The first-job guide (plan PR 11b) listens for this: a finished run, not a stopped one.
    if (!stopped && !coach) document.dispatchEvent(new CustomEvent<ShopEvent>(SHOP_EVENT, { detail: { kind: 'run', cls: a.cls, rig: a.kind === 'laps' ? a.rig : 'shaker' } }))
    reportHolder.replaceChildren(report)
    sync()
    const head = report.querySelector<HTMLElement>('.report-head')
    const broken = a.kind === 'laps' ? a.runner.run.w.broken : null
    // A run that lasted every lap drives on through the finish arch in 3D (v1.26), and so does a ghost that lasted too.
    const done = a.kind === 'laps' && !stopped && !broken && view3d.works()
      ? { mine: rollOut(a.runner), ghost: a.race ? rollOut(a.race.runner) : [] }
      : null
    if (live.classList.contains('full') || coach) {
      // Full page: the replay keeps the screen, with the report's own headline and the way to the rest of it.
      ended = true
      endHead.replaceChildren(...(head ? [...head.childNodes].map((n) => n.cloneNode(true)) : []))
      let first: HTMLElement = seeReport
      if (coach && a.kind === 'laps') {
        const end = coach.ended(broken, a.runner.lap, lapResult(a.runner))
        endHead.textContent = end.words
        first = end.button
        endRow.replaceChildren(first)
      }
      if (a.kind === 'laps' && !stopped) {
        holding = window.setTimeout(() => {
          holding = 0
          layout()
          first.focus({ preventScroll: true })
        }, FEEL.holdMs)
      }
      layout()
      view3d.finish(broken, done)
      if (a.kind === 'laps' && !stopped) moment(a, live)
      if (!holding) first.focus({ preventScroll: true })
      return
    }
    layout()
    head?.after(view3d.element)
    view3d.finish(broken, done)
    if (a.kind === 'laps' && !stopped) moment(a, view3d.element)
    head?.focus({ preventScroll: true })
    report.scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth', block: 'start' })
  }

  /** The stamp for how a run on the laps ended, with its sound: the break's own comes from `finish`. */
  function moment(a: Extract<Active, { kind: 'laps' }>, host: HTMLElement): void {
    const broken = a.runner.run.w.broken
    if (broken) breakMoment(host, broken, tf('feel.lap', { lap: String(a.runner.lap) }))
    else {
      lastedMoment(host, a.runner.rig.maxLaps)
      sound.lasted()
    }
  }

  /**
   * The report's ghost lines: how the run went against the ghost (if it
   * raced one), and whether it's a new best (which becomes the ghost).
   */
  function raceVerdict(report: HTMLElement, a: Extract<Active, { kind: 'laps' }>, mine: ReturnType<typeof ghostFromRun>): void {
    const lines: string[] = []
    const r = a.race
    if (r) {
      // The ghost's own run as driven here; if yours ended first, the rest of its run is what it did before.
      const g = r.runner
      const lastLap = g.laps[g.laps.length - 1]
      const theirs = g.done ? { distance: lastLap?.endDistance ?? 0 } : r.pick.ghost
      lines.push(tf(r.pick.source === 'best' ? 'ghost.againstBest' : 'ghost.againstFriend', { how: raceText(mine, theirs) }))
    }
    if (race.record(mine)) lines.push(tf('ghost.newBest', { dist: distanceText(mine.distance) }))
    if (lines.length === 0) return
    const box = el('div', 'ghost-verdict')
    for (const l of lines) box.append(el('p', '', l))
    const head = report.querySelector('.report-head')
    if (head) head.after(box)
    else report.prepend(box)
  }

  store.onChange((change) => {
    // A new class is a new truck: drop the run in progress. Part and setting changes wait for the next run.
    if (change === 'class' || change === 'bench') {
      reset()
      // The bar was about the truck that has just left the bench.
      rerun.hidden = true
    }
  })

  box.append(testing, rigRow, raidRow, rigText, lastLine, start, race.element, soundRow, live, reportHolder)
  sync()
  coach?.ready({
    begin,
    stop: reset,
    fast: () => { fast = true },
    dispose() {
      reset()
      view3d.dispose()
      sound.dispose()
    },
  })
  return box
}
