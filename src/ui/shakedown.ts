/**
 * Shakedown, the daily (Kelbo, 24 December 2026): the day's badly set up
 * truck, three runs on the day's road, and the tuning between them. The
 * farthest run counts.
 *
 * Like the coached first run it's the real test track (shopPanel) with a
 * truck of its own, over the whole page, so nothing here touches the garage
 * or the career. The rules are in `src/sim/shakedown.ts`, the log on this
 * phone in `src/persist/shakedown.ts`.
 */
import { CLASSES } from '../data/classes'
import type { TruckBuild } from '../data/kit'
import { FAULTS, SHAKEDOWN, type ShakedownDay } from '../data/shakedown'
import { t, tf, type StringKey } from '../data/strings'
import { bestRun, dailyStreak, dayOver, readDaily, writeDaily, type DailyEntry, type DailyLog, type DailyRun } from '../persist/shakedown'
import { partIn, stockBuild } from '../sim/build'
import { lapLength, type LapRun } from '../sim/laps'
import { handedTruck, medalFor, medalMarks, shakedownDay, shakedownNumber, shakedownRig, type Medal } from '../sim/shakedown'
import { axleTune, linkAxles, type AxleTune } from './axleTune'
import { LAST_YEAR, makeBuildStore, readLinkAxles, type End } from './buildStore'
import { button, el, num } from './dom'
import { jumpTo, type Jump } from './fixes'
import { groundName } from './paceCheck'
import { lapReport } from './report'
import { codeBox, copyText } from './saves'
import { shopPanel } from './shop'

const GAME_URL = 'https://bumpstop.longlight.games/'
const MEDALS: readonly Medal[] = ['gold', 'silver', 'bronze']
const MEDAL_MARK: Record<Medal, string> = { gold: '🥇', silver: '🥈', bronze: '🥉' }
/** Starts the slider ids here, so they never clash with the build screen's under this page. */
const TUNE_ID = 'daily-tune'

const medalWord = (m: Medal | null) => t(m ? `daily.${m}` : 'daily.noMedal')
const runs = String(SHAKEDOWN.runs)
/** Kilometres to 10 m, rounded down as the medal marks are, so a run that reads the same as a mark has reached it. */
const dist = (m: number) => tf('ghost.km', { n: num(Math.floor(m / 10) / 100, 2) })

/** The phone's own calendar day, so a new truck comes at the player's midnight. */
export function dayKey(now: Date = new Date()): string {
  const two = (n: number) => String(n).padStart(2, '0')
  return `${String(now.getFullYear()).padStart(4, '0')}-${two(now.getMonth() + 1)}-${two(now.getDate())}`
}

/** The start screen's button: today's number, and how today is going. */
export function shakedownLabel(): { title: string; sub: string; open: boolean } {
  const number = shakedownNumber(dayKey())
  if (number === null) return { title: t('daily.name'), sub: t('daily.early'), open: false }
  const title = tf('daily.title', { n: String(number) })
  const entry = readDaily()[number]
  const best = bestRun(entry)
  if (!best) return { title, sub: t('daily.pitch'), open: true }
  if (!dayOver(entry)) return { title, sub: tf('daily.resume', { run: String(entry!.runs.length + 1), runs, dist: dist(best.run.distance) }), open: true }
  const medal = medalFor(shakedownDay(number), best.run.distance)
  return { title, sub: medal ? tf('daily.done', { medal: medalWord(medal) }) : t('daily.doneNone'), open: true }
}

/** The text to share: the number, the result and the game's address. Nothing in it is about the player. */
export function shareText(log: DailyLog, number: number): string {
  const day = shakedownDay(number)
  const entry = log[number]
  const best = bestRun(entry)
  if (!entry || !best) return ''
  const medal = medalWord(medalFor(day, best.run.distance))
  const streak = dailyStreak(log, number)
  const marks = entry.runs.map((r) => {
    const m = medalFor(day, r.distance)
    return m ? MEDAL_MARK[m] : '▫️'
  })
  return [
    `${t('game.name')} ${tf('daily.title', { n: String(number) })}`,
    best.run.broke ? tf('daily.shareBest', { medal, dist: dist(best.run.distance) }) : tf('daily.shareLasted', { medal, n: String(best.n) }),
    marks.join('') + (streak > 1 ? ` ${tf('daily.streak', { n: String(streak) })}` : ''),
    GAME_URL,
  ].join('\n')
}

/** A setting the day's truck came with wrong: the crew chief's word before the last run. */
function clue(day: ShakedownDay): string {
  return tf('daily.clue', { setting: t(`build.${FAULTS[day.faults[0]!][0].setting}` as StringKey).toLowerCase() })
}

/** Did the tuning help? Run `i` against the best run before it, or empty for the first run. */
export function against(made: readonly DailyRun[], i: number): string {
  const best = bestRun({ runs: made.slice(0, i) })
  const run = made[i]
  if (!best || !run) return ''
  // From the distances as shown, so the sum on screen always adds up.
  const by = Math.floor(run.distance / 10) - Math.floor(best.run.distance / 10)
  const n = String(best.n)
  if (by === 0) return tf('daily.same', { n })
  return tf(by > 0 ? 'daily.further' : 'daily.shorter', { by: dist(Math.abs(by) * 10), n })
}

function toRun(run: LapRun, lap: number): DailyRun {
  const b = run.broken
  return { distance: run.wear.distance, lap, broke: b ? { kind: b.kind, corner: b.corner } : null }
}

function brokeWords(r: DailyRun): Record<'what' | 'where', string> {
  const b = r.broke!
  return {
    what: t(`fail.${b.kind}` as StringKey),
    where: b.corner >= 0 && b.kind !== 'frame' ? t(`corner.${b.corner}` as StringKey) : t('slot.frame').toLowerCase(),
  }
}

/** Open today's Shakedown over `app`. `done` runs when it closes. */
export function openShakedown(app: HTMLElement, done: () => void): void {
  const number = shakedownNumber(dayKey())
  if (number === null) return
  const day = shakedownDay(number)
  const rig = shakedownRig(day)
  const log = readDaily()
  const entry: DailyEntry = (log[number] ??= { runs: [] })
  const save = () => writeDaily(log)
  const handed = handedTruck(day)

  const builds = Object.fromEntries(CLASSES.map((c) => [c.id, stockBuild(c.id)])) as Record<TruckBuild['cls'], TruckBuild>
  builds[day.cls] = entry.tune ? { ...handed, ...entry.tune } : handed
  const store = makeBuildStore({ builds, cls: day.cls, year: LAST_YEAR })
  store.onChange(() => {
    const { front, rear } = store.build()
    entry.tune = { front, rear }
    save()
    for (const a of axles) a.update()
  })

  const page = el('div', 'first-run daily')
  page.setAttribute('role', 'dialog')
  page.setAttribute('aria-modal', 'true')
  page.setAttribute('aria-label', tf('daily.title', { n: String(number) }))
  const desk = el('section', 'panel daily-desk')
  let axles: AxleTune[] = []
  /** The last run made this visit, for its report. */
  let last: LapRun | null = null

  let track: { begin: () => void; stop: () => void } | null = null
  const line = el('p', 'coach-line', t('daily.loading'))

  const close = () => {
    track?.stop()
    page.remove()
    app.inert = false
    done()
  }
  page.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') close()
  })

  function start(): void {
    entry.running = true
    save()
    line.textContent = t('daily.loading')
    desk.hidden = true
    panel.hidden = false
    track?.begin()
  }

  function toDesk(): void {
    track?.stop()
    panel.hidden = true
    desk.hidden = false
    drawDesk()
    page.scrollTop = 0
    desk.querySelector<HTMLElement>('h2')?.focus({ preventScroll: true })
  }

  const panel = shopPanel(store, undefined, {
    line,
    course: { rig, seed: day.seed, airC: SHAKEDOWN.airTemp },
    controls: true,
    ready: (r) => { track = r },
    // No 3D on this phone: the run plays on the traces instead.
    failed: () => {},
    frame(_lap, _heat, distance) {
      const medal = medalFor(day, distance)
      const text = tf(medal ? 'daily.liveMedal' : 'daily.live', {
        n: String(entry.runs.length + 1), runs, dist: dist(distance), medal: medalWord(medal).toLowerCase(),
      })
      if (line.textContent !== text) line.textContent = text
    },
    ended(_broken, lap, run) {
      last = run
      const made = toRun(run, lap)
      entry.runs.push(made)
      delete entry.running
      save()
      const far = dist(made.distance)
      return {
        words: `${made.broke ? tf('daily.broke', { dist: far, ...brokeWords(made) }) : tf('daily.lasted', { dist: far })} ${against(entry.runs, entry.runs.length - 1)}`.trim(),
        button: button(dayOver(entry) ? t('daily.seeResult') : tf('daily.next', { n: String(entry.runs.length + 1) }), 'btn start-btn', toDesk),
      }
    },
  })
  panel.querySelector('.live-top')?.append(button(t('daily.close'), 'btn chip-btn size-btn', close))
  panel.hidden = true

  /** Medals and how far each one needs, with the best run so far against them. */
  function marksBlock(): HTMLElement {
    const marks = medalMarks(day)
    const best = bestRun(entry)
    const list = el('ul', 'daily-marks')
    for (const m of MEDALS) {
      const got = !!best && best.run.distance >= marks[m]
      const item = el('li', got ? 'got' : '')
      item.append(el('span', 'daily-medal', `${MEDAL_MARK[m]} ${medalWord(m)}`), el('strong', '', dist(marks[m])))
      list.append(item)
    }
    return list
  }

  function runsBlock(): HTMLElement {
    const list = el('ol', 'daily-runs')
    entry.runs.forEach((r, i) => {
      const li = el('li')
      li.append(
        el('strong', '', tf('daily.runLine', { n: String(i + 1), dist: dist(r.distance) })),
        el('span', 'small', r.broke ? tf('daily.runBroke', { ...brokeWords(r), lap: String(r.lap) }) : t('daily.runLasted')),
      )
      const change = against(entry.runs, i)
      if (change) li.append(el('span', 'small', change))
      list.append(li)
    })
    return list
  }

  /** The day is over, so what somebody did to the truck can come out. */
  function wrongBlock(): HTMLElement[] {
    const list = el('ul', 'raid-list')
    for (const id of day.faults) list.append(el('li', '', t(`daily.fault.${id}`)))
    return [el('h3', '', t('daily.wrong')), list]
  }

  function reportBlock(onFix: (jump: Jump) => void): HTMLElement | null {
    if (!last) return null
    return lapReport(last, false, null, { rig: 'tortureLoop', cls: day.cls, truck: store.truck(), year: LAST_YEAR, onFix, onRunAgain: () => {}, daily: tf('daily.title', { n: String(number) }) })
  }

  function tuneBlock(): HTMLElement {
    const box = el('div', 'tune')
    const draw = (linked: boolean, open: End) => {
      axles = (['front', 'rear'] as const).map((end) => axleTune(store, end, { open: end === open, linked, group: TUNE_ID, prefix: TUNE_ID }))
      box.replaceChildren(
        el('h3', '', t('daily.tune')),
        el('p', 'small', t('daily.tuneLead')),
        linkAxles(linked, TUNE_ID, (on) => draw(on, axles[1]!.element.open ? 'rear' : 'front')),
        ...axles.map((a) => a.element),
        button(t('daily.asHanded'), 'btn', () => {
          store.setBuild(handed, 'part')
          draw(linked, 'front')
        }),
      )
      for (const a of axles) a.update()
    }
    draw(readLinkAxles(), 'front')
    return box
  }

  function shareBlock(): HTMLElement {
    const box = el('div', 'daily-share')
    const note = el('p', 'small')
    note.setAttribute('role', 'status')
    const out = codeBox(t('daily.shareLabel'), 'daily-share')
    out.wrap.hidden = true
    const share = async () => {
      const text = shareText(log, number!)
      if (typeof navigator.share === 'function') {
        try {
          await navigator.share({ text })
          note.textContent = t('daily.shared')
          return
        } catch (err) {
          // Closing the share sheet isn't a failure; anything else falls back to copying.
          if (err instanceof DOMException && err.name === 'AbortError') return
        }
      }
      if (await copyText(text)) note.textContent = t('daily.copied')
      else {
        note.textContent = t('saves.copyFailed')
        out.box.value = text
        out.wrap.hidden = false
        out.box.focus()
      }
    }
    box.append(button(t('daily.share'), 'btn start-btn', () => void share()), note, out.wrap)
    return box
  }

  function drawDesk(): void {
    const head = el('div', 'daily-head')
    const title = el('h2', '', tf('daily.title', { n: String(number) }))
    title.tabIndex = -1
    head.append(title, button(t('daily.close'), 'btn', close))
    desk.replaceChildren(head)
    const best = bestRun(entry)

    if (dayOver(entry) && best) {
      axles = []
      const medal = medalFor(day, best.run.distance)
      const streak = dailyStreak(log, number!)
      const result = el('div', 'daily-result')
      result.append(
        el('p', 'daily-big', medal ? `${MEDAL_MARK[medal]} ${medalWord(medal)}` : medalWord(null)),
        el('p', '', best.run.broke ? tf('daily.resultBest', { dist: dist(best.run.distance) }) : tf('daily.resultLasted', { n: String(best.n) })),
      )
      if (streak > 1) result.append(el('p', '', tf('daily.streak', { n: String(streak) })))
      desk.append(result, shareBlock(), marksBlock(), runsBlock(), ...wrongBlock(), el('p', 'small', t('daily.midnight')))
      return
    }

    const next = String(entry.runs.length + 1)
    const tune = entry.running ? null : tuneBlock()
    if (entry.runs.length === 0) {
      const b = store.build()
      desk.append(
        el('p', 'lead', tf('daily.lead', { runs })),
        el('p', 'daily-truck', tf('daily.truck', {
          cls: t(CLASSES.find((c) => c.id === day.cls)!.name),
          dampers: t(partIn(b, 'dampers').name).toLowerCase(),
          tires: t(partIn(b, 'tires').name).toLowerCase(),
        })),
        el('h3', '', t('daily.road')),
        el('p', '', tf('daily.roadText', {
          grounds: roadWords(day), lap: dist(lapLength(rig)), laps: String(rig.maxLaps), speed: num(day.start), step: num(SHAKEDOWN.speedStep),
        })),
      )
    }
    desk.append(el('h3', '', t('daily.marks')), marksBlock())
    if (entry.runs.length > 0) desk.append(el('h3', '', t('daily.runs')), runsBlock())
    if (entry.running) desk.append(el('p', '', t('daily.unfinished')))
    else {
      // Ahead of the report: its fix buttons jump down to the sliders, right past anything below it.
      if (entry.runs.length === SHAKEDOWN.runs - 1) desk.append(el('p', 'daily-clue', clue(day)))
      const report = reportBlock((jump) => jumpTo(jump, desk, TUNE_ID))
      if (report) desk.append(report)
      desk.append(tune!)
    }
    const bar = el('div', 'daily-bar')
    bar.append(button(tf(entry.running ? 'daily.again' : 'daily.start', { n: next, runs }), 'btn start-btn', start))
    desk.append(bar)
  }

  page.append(desk, panel)
  app.inert = true
  document.body.append(page)
  drawDesk()
  desk.querySelector<HTMLElement>('h2')?.focus({ preventScroll: true })
}

/** "Whoops, washboard and rock garden". */
function roadWords(day: ShakedownDay): string {
  const names = day.road.map(([g]) => groundName(g))
  const text = names.length > 1 ? `${names.slice(0, -1).join(', ')} ${t('daily.and')} ${names[names.length - 1]}` : names.join('')
  return text.charAt(0).toUpperCase() + text.slice(1)
}
