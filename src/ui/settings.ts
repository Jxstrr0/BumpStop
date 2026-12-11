/**
 * The settings panel (plan PR 12): graphics and offline play.
 *
 * - Graphics: Auto, Lite, Full or Ultra (`src/render/tiers.ts`). Under the
 *   buttons, a line says what the 3D is drawing at now, so the player can
 *   see Auto step down.
 * - Works offline: whether this copy of the game opens with no signal
 *   (`src/pwa/register.ts`).
 * - Co-driver (27 November 2026): the radio calls on a raid stage, On,
 *   Words only or Off, and their volume (`src/audio/radio.ts`).
 * - Highlighter (8 December 2026): other highlighter colours, shown only to
 *   a Longlight Supporter (`src/ui/highlighter.ts`).
 * - Play counts (11 December 2026): anonymous play counts On or Off, under
 *   Help and about, hidden on itch (`src/analytics.ts`).
 *
 * The layout every Longlight game shares (Kelbo, 8 December 2026; each game
 * keeps its own look): a Saves card on top (On this phone, Backup code,
 * Cloud backup, each with its state, and a "Safe in N places" or "Only on
 * this phone" badge; a row opens the saves as their own page, with
 * ‹ Settings to come back), then folds in the shared order Sound, Display,
 * Game, Help and about, one open at a time, each closed fold saying what is
 * set. Keep new settings in one of those folds.
 */
import { TIERS, type GraphicsChoice } from '../data/graphics'
import { RADIO_CREDIT } from '../data/radio'
import { RECORDINGS } from '../data/recordings'
import { getRadio, RADIO_MODES } from '../audio/radio'
import { t, tf, type StringKey } from '../data/strings'
import { offlineState } from '../pwa/register'
import { currentTier, graphicsChoice, onTierChange, setGraphicsChoice, tierPinned } from '../render/tiers'
import { el, reveal } from './dom'
import { canOpenPassport, openStoredPassport } from '../persist/passport'
import { isSupporter, onSupporter } from '../persist/supporter'
import { HIGHLIGHTERS, highlighter, setHighlighter } from './highlighter'
import { supporterLine } from './supporterLine'
import type { Cloud } from '../persist/cloud'
import type { Garage } from './garage'
import { backupText, button, setSavesOpener, whenText, type SavesPart } from './saves'
import { lastBackupAt } from '../persist/safety'
import { readDev } from './devMode'
import { playCountsPref, playCountsShown, setPlayCounts } from '../analytics'

const SUPPORT_URL = 'https://longlight.games/support.html'
/** The studio's privacy page, which says what Play counts sends (keep it true: src/analytics.ts). */
const PRIVACY_URL = 'https://longlight.games/privacy.html'

/** What Settings is built from: the open garage, its cloud copy, the Dev mode panel and the Help panel. */
export interface SettingsParts {
  garage: Garage
  cloud: Cloud
  dev: HTMLElement
  help: HTMLElement
}

/** The places this garage is kept: this phone, plus a backup in the last 30 days, plus a working cloud copy. */
export function safePlaces(lastBackup: number | null, cloudOn: boolean, cloudOk: boolean, now = Date.now()): number {
  let n = 1
  if (lastBackup !== null && now - lastBackup < 30 * 86_400_000) n++
  if (cloudOn && cloudOk) n++
  return n
}

const CHOICES: readonly GraphicsChoice[] = ['auto', 'lite', 'full', 'ultra']

export function settingsPanel(parts: SettingsParts): HTMLElement {
  const { garage, cloud } = parts
  const box = el('section', 'panel settings')
  box.id = 'settings'
  box.append(el('h2', '', t('settings.title')))

  // --- The Saves card ---
  const card = el('section', 'msaves')
  card.setAttribute('aria-label', t('menu.saves'))
  const badge = el('span', 'mbadge')
  const cardHead = el('div', 'mhd')
  cardHead.append(el('h3', '', t('menu.saves')), badge)
  function saveRow(part: SavesPart, name: string): { b: HTMLButtonElement; sub: HTMLElement } {
    const b = button('', 'mrow')
    const text = el('span')
    const sub = el('small')
    text.append(el('b', '', name), sub)
    b.append(text)
    b.addEventListener('click', () => openSaves(part))
    return { b, sub }
  }
  const phone = saveRow('phone', t('saves.phoneTitle'))
  const codeRow = saveRow('code', t('saves.backupTitle'))
  const cloudRow = saveRow('cloud', t('saves.cloudTitle'))
  card.append(cardHead, phone.b, codeRow.b, cloudRow.b)
  function drawCard(): void {
    const s = garage.status()
    const n = String(garage.slot)
    phone.sub.textContent = s.kind === 'saved' ? tf('menu.phoneSaved', { n, when: whenText(s.at) }) : s.kind === 'idle' ? tf('menu.phoneIdle', { n }) : t('menu.phoneFailed')
    phone.sub.className = s.kind === 'failed' || s.kind === 'readOnly' ? 'warn' : ''
    const last = lastBackupAt()
    codeRow.sub.textContent = backupText(last)
    codeRow.sub.className = last === null ? 'warn' : ''
    const c = cloud.state
    const cloudOk = c.on && !cloud.error
    cloudRow.sub.textContent = c.on ? cloud.status() : t('menu.cloudOff')
    cloudRow.sub.className = cloudOk ? '' : 'warn'
    const places = safePlaces(last, c.on, cloudOk && c.last > 0) // cloud counts once a copy has gone up
    badge.textContent = places > 1 ? tf('menu.safeIn', { n: String(places) }) : t('menu.onlyPhone')
    badge.className = `mbadge ${places > 1 ? 'ok' : 'warn'}`
  }
  garage.onStatus(drawCard)
  const before = cloud.onChange
  cloud.onChange = () => {
    before?.()
    drawCard()
  }
  box.append(card)

  // --- Graphics ---
  const gHead = el('h3', '', t('graphics.title'))
  const gLead = el('p', 'small', t('graphics.lead'))
  const row = el('div', 'btn-row chip-row')
  row.setAttribute('role', 'group')
  row.setAttribute('aria-label', t('graphics.title'))
  const buttons = CHOICES.map((c) => {
    const b = el('button', 'btn chip-btn', t(`graphics.${c}` as StringKey))
    b.type = 'button'
    b.addEventListener('click', () => {
      setGraphicsChoice(c)
      show()
    })
    row.append(b)
    return b
  })
  const now = el('p', 'small')
  now.setAttribute('aria-live', 'polite')
  // Smooth edges are set when a 3D view is made: say so when a pick changes them.
  const startAntialias = TIERS[currentTier()].antialias
  const reloadNote = el('p', 'small', t('graphics.reload'))

  function show(): void {
    const choice = graphicsChoice()
    CHOICES.forEach((c, i) => buttons[i]!.setAttribute('aria-pressed', String(c === choice)))
    const tier = t(`graphics.${currentTier()}` as StringKey)
    now.textContent = tierPinned()
      ? tf('graphics.pinned', { tier })
      : choice === 'auto'
        ? tf('graphics.nowAuto', { tier })
        : tf('graphics.now', { tier })
    reloadNote.hidden = TIERS[currentTier()].antialias === startAntialias
  }
  onTierChange(show)
  show()

  const tiers = el('ul', 'small tier-list')
  for (const id of ['lite', 'full', 'ultra'] as const) {
    const li = el('li')
    li.append(el('strong', '', t(`graphics.${id}`)), ' ', t(`graphics.${id}Text`))
    tiers.append(li)
  }

  // --- Offline ---
  const oHead = el('h3', '', t('offline.title'))
  const oLine = el('p', 'small', t(`offline.${offlineState()}`))

  // --- Co-driver ---
  const radio = getRadio()
  const rHead = el('h3', '', t('radio.title'))
  const rLead = el('p', 'small', t('radio.lead'))
  const rRow = el('div', 'btn-row chip-row')
  rRow.setAttribute('role', 'group')
  rRow.setAttribute('aria-label', t('radio.title'))
  const rNote = el('p', 'small')
  rNote.setAttribute('aria-live', 'polite')
  // A browser with no sound only offers the words.
  const modes = radio.canPlay ? RADIO_MODES : RADIO_MODES.filter((m) => m !== 'on')
  const rButtons = modes.map((m) => {
    const b = el('button', 'btn chip-btn', t(`radio.${m}` as StringKey))
    b.type = 'button'
    b.addEventListener('click', () => {
      radio.setMode(m)
      showRadio()
    })
    rRow.append(b)
    return b
  })
  const volLabel = el('label', 'radio-volume')
  const volName = el('span', '', t('radio.volume'))
  const vol = el('input')
  vol.type = 'range'
  vol.min = '0'
  vol.max = '100'
  vol.step = '5'
  const volValue = el('span', 'radio-volume-value')
  volLabel.append(volName, vol, volValue)
  vol.addEventListener('input', () => {
    radio.setVolume(Number(vol.value) / 100)
    showRadio()
  })
  function showRadio(): void {
    const m = radio.canPlay ? radio.mode() : 'captions'
    modes.forEach((id, i) => rButtons[i]!.setAttribute('aria-pressed', String(id === m)))
    rNote.textContent = radio.canPlay ? t(`radio.${m}Text` as StringKey) : t('radio.noSound')
    const pct = String(Math.round(radio.volume() * 100))
    vol.value = pct
    volValue.textContent = tf('radio.volumeValue', { pct })
    vol.setAttribute('aria-valuetext', volValue.textContent)
    volLabel.hidden = !radio.canPlay || m !== 'on'
  }
  showRadio()

  // --- Highlighter (Longlight Supporters only) ---
  const hBox = el('div', 'highlighter-set')
  const hRow = el('div', 'btn-row chip-row')
  hRow.setAttribute('role', 'group')
  hRow.setAttribute('aria-label', t('highlighter.title'))
  const hButtons = HIGHLIGHTERS.map((h) => {
    const b = el('button', 'btn chip-btn', t(`highlighter.${h}`))
    b.type = 'button'
    b.addEventListener('click', () => {
      setHighlighter(h)
      showHighlighter()
    })
    hRow.append(b)
    return b
  })
  hBox.append(el('h3', '', t('highlighter.title')), el('p', 'small', t('highlighter.lead')), hRow)
  function showHighlighter(): void {
    hBox.hidden = !isSupporter()
    const now = highlighter()
    HIGHLIGHTERS.forEach((h, i) => hButtons[i]!.setAttribute('aria-pressed', String(h === now)))
  }
  onSupporter(showHighlighter)
  showHighlighter()

  // Credits (plan PR 13): who made it and what it's made with. The full list is CREDITS.md.
  const cHead = el('h3', '', t('credits.title'))
  const credits = el('ul', 'small credit-list')
  for (const key of ['credits.made', 'credits.fonts', 'credits.code'] as const) credits.append(el('li', '', t(key)))
  // The sound: made in code, plus a credit for every real recording (src/data/recordings.ts).
  if (RECORDINGS.length === 0) {
    credits.append(el('li', '', t('credits.sound')))
  } else {
    const sound = el('li', '', t('credits.soundMixed'))
    const list = el('ul')
    // Two takes of the same sound share a title, so each title is listed once.
    const seen = new Set<string>()
    for (const rec of RECORDINGS) {
      if (seen.has(rec.title)) continue
      seen.add(rec.title)
      list.append(el('li', '', tf('credits.recording', { title: rec.title, author: rec.author, licence: rec.licence, source: rec.source })))
    }
    sound.append(list)
    credits.append(sound)
  }
  credits.append(el('li', '', tf('credits.radio', { voice: RADIO_CREDIT.voice, author: RADIO_CREDIT.author, source: RADIO_CREDIT.source })))
  // The Longlight Passport (a studio piece, persist/passport.ts): the stamp the autosave keeps, sent by link.
  const pHead = el('h3', '', t('passport.title'))
  const pLead = el('p', 'small', t('passport.lead'))
  const pBtn = el('button', 'btn', t('passport.button'))
  pBtn.type = 'button'
  pBtn.style.borderColor = '#D97757'
  const pNote = el('p', 'small', '')
  pNote.hidden = true
  // Straight from the tap: a browser only opens a new tab from one.
  pBtn.addEventListener('click', () => {
    const sent = openStoredPassport()
    pNote.hidden = sent
    if (!sent) pNote.textContent = t('passport.none')
  })
  const passport = canOpenPassport() ? [pHead, pLead, pBtn, pNote] : []

  // --- Play counts (src/analytics.ts): anonymous, no cookies; On by default, hidden on itch ---
  const aBox = el('div', 'play-counts')
  const aRow = el('div', 'btn-row chip-row')
  aRow.setAttribute('role', 'group')
  aRow.setAttribute('aria-label', t('playCounts.title'))
  const aButtons = ([true, false] as const).map((on) => {
    const b = el('button', 'btn chip-btn', t(on ? 'playCounts.on' : 'playCounts.off'))
    b.type = 'button'
    b.addEventListener('click', () => {
      setPlayCounts(on)
      showPlayCounts()
    })
    aRow.append(b)
    return b
  })
  const aLead = el('p', 'small', `${t('playCounts.lead')} `)
  const privacy = el('a', '', t('playCounts.privacy'))
  privacy.href = PRIVACY_URL
  privacy.target = '_blank'
  privacy.rel = 'noopener'
  aLead.append(privacy)
  aBox.append(el('h3', '', t('playCounts.title')), aRow, aLead)
  function showPlayCounts(): void {
    aBox.hidden = !playCountsShown()
    const on = playCountsPref() !== 'off'
    aButtons[0]!.setAttribute('aria-pressed', String(on))
    aButtons[1]!.setAttribute('aria-pressed', String(!on))
  }
  showPlayCounts()

  // Help: the lessons and glossary stay their own panel on the More tab.
  const toHelp = button(t('menu.toHelp'), 'btn')
  toHelp.addEventListener('click', () => reveal(parts.help, { behavior: 'smooth', block: 'start' }))

  // --- The folds, in the shared order ---
  const sums = {
    sound: () => {
      const m = radio.canPlay ? radio.mode() : 'captions'
      return m === 'on' ? tf('menu.soundOn', { pct: String(Math.round(radio.volume() * 100)) }) : tf('menu.soundMode', { mode: t(`radio.${m}` as StringKey).toLowerCase() })
    },
    display: () => tf('menu.displaySum', { choice: t(`graphics.${graphicsChoice()}` as StringKey), tier: t(`graphics.${currentTier()}` as StringKey) }),
    game: () => `${t(`menu.offline.${offlineState()}` as StringKey)} · ${readDev().on ? t('menu.devOn') : t('menu.devOff')}`,
    help: () => (playCountsShown() && playCountsPref() === 'off' ? `${t('menu.helpSum')} · ${t('menu.playOff')}` : t('menu.helpSum')),
  }
  type FoldId = keyof typeof sums
  const summaries: Partial<Record<FoldId, HTMLElement>> = {}
  function fold(id: FoldId, name: string, body: (HTMLElement | null)[]): HTMLDetailsElement {
    const d = el('details', 'mfold')
    d.dataset.fold = id
    const sum = el('summary')
    const small = el('small', '', sums[id]())
    summaries[id] = small
    sum.append(el('b', '', name), small)
    const inner = el('div', 'mfbody')
    inner.append(...body.filter((b): b is HTMLElement => b !== null))
    d.append(sum, inner)
    // Keep the closed line true to what was just changed inside.
    inner.addEventListener('click', drawSums)
    inner.addEventListener('input', drawSums)
    inner.addEventListener('change', drawSums)
    return d
  }
  function drawSums(): void {
    for (const id of Object.keys(sums) as FoldId[]) {
      const s = summaries[id]
      if (s) s.textContent = sums[id]()
    }
  }
  onTierChange(drawSums)
  parts.dev.classList.add('in-fold')
  const folds = [
    fold('sound', t('menu.sound'), [rHead, rLead, rRow, rNote, volLabel]),
    fold('display', t('menu.display'), [gHead, gLead, row, now, reloadNote, tiers, hBox]),
    fold('game', t('menu.game'), [oHead, oLine, parts.dev]),
    fold('help', t('menu.helpAbout'), [toHelp, ...passport, aBox, cHead, credits, supporterLine(true)]),
  ]
  // One fold open at a time (toggle doesn't bubble, so listen on the way down).
  box.addEventListener('toggle', (e) => {
    const d = e.target
    if (!(d instanceof HTMLDetailsElement) || !d.open || !d.classList.contains('mfold')) return
    for (const f of folds) if (f !== d) f.open = false
  }, true)

  const support = el('a', 'support-link msupport', t('footer.support'))
  support.href = SUPPORT_URL
  support.target = '_blank'
  support.rel = 'noopener'
  box.append(...folds, support)

  // The saves page: set up by moreTab once the panels are on the page.
  function openSaves(part: SavesPart): void {
    savesView(part)
  }
  let savesView: (part: SavesPart) => void = () => {}
  ;(box as SettingsBox).setSavesView = (fn) => {
    savesView = fn
  }
  ;(box as SettingsBox).drawCard = () => {
    drawCard()
    drawSums()
  }
  drawCard()
  return box
}

type SettingsBox = HTMLElement & { setSavesView?: (fn: (part: SavesPart) => void) => void; drawCard?: () => void }

/**
 * The More tab: Settings, with the saves as their own page behind its Saves
 * card. Opening the saves hides everything else on the tab and puts a
 * ‹ Settings button at the top of them; that button brings Settings back.
 */
export function moreTab(settings: HTMLElement, saves: HTMLElement, rest: HTMLElement[]): HTMLElement[] {
  const back = button(t('menu.back'), 'btn small-btn saves-back')
  saves.prepend(back)
  saves.hidden = true
  const main = [settings, ...rest]
  const box = settings as SettingsBox
  const motion = (): ScrollBehavior => (window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth')
  const open = (part: SavesPart): void => {
    for (const m of main) m.hidden = true
    saves.hidden = false
    const at = part === 'code' ? document.getElementById('saves-code') : part === 'cloud' ? document.getElementById('saves-cloud') : saves
    reveal(at ?? saves, { behavior: 'auto', block: 'start' })
  }
  box.setSavesView?.(open)
  setSavesOpener(open)
  back.addEventListener('click', () => {
    saves.hidden = true
    for (const m of main) m.hidden = false
    box.drawCard?.()
    reveal(settings, { behavior: motion(), block: 'start' })
  })
  return [settings, saves, ...rest]
}
