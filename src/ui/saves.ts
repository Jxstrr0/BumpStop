/**
 * The saves screens (plan PR 8):
 *
 * - `savesPanel`: On this phone (the three garage slots, how the last save
 *   went, whether the browser promised to keep our storage), Backup code
 *   (copy a save code, save a backup file, load one back) and Cloud backup
 *   (persist/cloud.ts: the switch, the cloud code, Restore from cloud).
 * - `backupReminder`: a quiet bar at the top of the page when the garage
 *   holds something worth keeping (`worthBackingUp`: a career past its
 *   first job, or a free-play raid or ghost) and no backup in 14 days
 *   (`src/persist/safety.ts`).
 * - `shareBuildBlock`: copy this truck's build code, or paste one in, on
 *   the build screen.
 *
 * Anything that throws something away (delete a slot, load over one) needs
 * a second tap within three seconds.
 */
import { CLASSES, type ClassId } from '../data/classes'
import { t, tf, type StringKey } from '../data/strings'
import { decodeBuildCode, decodeSaveCode, encodeBuildCode, encodeSaveCode, SaveCodeError } from '../persist/code'
import {
  backupAgeDays, backupReminderDue, lastBackupAt, markBackedUp, readBackupFile, saveBackupFile, storageProtected,
} from '../persist/safety'
import { hasProgress, worthBackingUp, type GarageSave } from '../persist/save'
import { clearSlotPhotos } from '../persist/album'
import { deleteSlot, setActiveSlot, slotSummary, writeSlot, type SlotNo, type SlotView } from '../persist/slots'
import { showCloudCode, type Cloud } from '../persist/cloud'
import { readGarages } from '../persist/cloudCopy'
import type { BuildStore } from './buildStore'
import { el, holdTaps, num, reveal } from './dom'
import type { Garage, SaveStatus } from './garage'

const className = (cls: ClassId) => t(CLASSES.find((c) => c.id === cls)!.name)

export function button(text: string, cls = 'btn small-btn'): HTMLButtonElement {
  const b = el('button', cls, text)
  b.type = 'button'
  return b
}

/** A button that needs a second tap within three seconds, showing `sure` in between. */
function twoTap(text: string, sure: string, action: () => void, cls = 'btn small-btn'): HTMLButtonElement {
  const b = button(text, cls)
  let armed = false
  let disarm = 0
  b.addEventListener('click', () => {
    if (armed) {
      window.clearTimeout(disarm)
      armed = false
      b.textContent = text
      action()
      return
    }
    armed = true
    b.textContent = sure
    holdTaps(b)
    disarm = window.setTimeout(() => {
      armed = false
      b.textContent = text
    }, 3000)
  })
  return b
}

/** "just now", "5 min ago", "3 h ago" or "on 2026-11-20". */
export function whenText(at: number, now = Date.now()): string {
  const min = Math.floor(Math.max(0, now - at) / 60_000)
  if (min < 1) return t('saves.when.now')
  if (min < 60) return tf('saves.when.min', { n: String(min) })
  if (min < 24 * 60) return tf('saves.when.hours', { n: String(Math.floor(min / 60)) })
  return tf('saves.when.date', { date: new Date(at).toLocaleDateString('en-CA') })
}

export function backupText(last: number | null): string {
  const days = backupAgeDays(last, Date.now())
  const when = days === null ? t('saves.backup.never') : days === 0 ? t('saves.backup.today') : days === 1 ? t('saves.backup.yesterday') : tf('saves.backup.days', { n: String(days) })
  return tf('saves.lastBackup', { when })
}

/** Copy text to the clipboard. False if the browser won't (then the player copies it from the box by hand). */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    return false
  }
}

/** A read-only box showing a code, selected when tapped so it's easy to copy by hand. */
export function codeBox(label: string, id: string): { wrap: HTMLElement; box: HTMLTextAreaElement } {
  const wrap = el('div', 'code-wrap')
  const lab = el('label', 'setting-label', label)
  const box = el('textarea', 'code-box')
  box.id = id
  lab.htmlFor = id
  box.readOnly = true
  box.rows = 3
  box.spellcheck = false
  box.addEventListener('focus', () => box.select())
  wrap.append(lab, box)
  wrap.hidden = true
  return { wrap, box }
}

/** An input box for pasting a code. */
export function pasteBox(label: string, id: string): { wrap: HTMLElement; box: HTMLTextAreaElement } {
  const wrap = el('div', 'code-wrap')
  const lab = el('label', 'setting-label', label)
  const box = el('textarea', 'code-box')
  box.id = id
  lab.htmlFor = id
  box.rows = 3
  box.spellcheck = false
  box.autocapitalize = 'off'
  box.setAttribute('autocomplete', 'off')
  wrap.append(lab, box)
  return { wrap, box }
}

export function errorText(err: unknown): string {
  return err instanceof SaveCodeError ? t(err.key) : t('code.notValid')
}

// ── The slots ──

function slotCard(view: SlotView, garage: Garage, onDeleted: () => void): HTMLElement {
  const card = el('li', 'slot-card')
  const here = view.slot === garage.slot
  if (here) card.classList.add('here')
  const head = el('p', 'slot-card-head')
  head.append(el('strong', '', tf('saves.slot', { n: String(view.slot) })))
  if (here) head.append(' ', el('span', 'chip cool', t('saves.here')))
  card.append(head)

  // The open slot shows what's in the garage now; the others show what was saved.
  const save = here ? garage.current() : view.save
  if (view.damaged) {
    card.append(el('p', 'small hot-text', t(view.unread ? 'saves.unread' : 'saves.damaged')))
  } else if (save && (!view.empty || (here && hasProgress(save)))) {
    const sum = slotSummary(save)
    card.append(el('p', 'slot-line', tf('saves.line', { cls: className(sum.cls), year: String(sum.year) })))
    if (sum.raid) {
      const raid = t(sum.raid.name)
      card.append(el('p', 'small', sum.raid.done ? tf('saves.raidDone', { raid }) : tf('saves.raidLine', { raid, n: String(sum.raid.stage + 1), total: String(sum.raid.stages) })))
    }
    if (!here && view.savedAt > 0) card.append(el('p', 'small', tf('saves.savedAgo', { when: whenText(view.savedAt) })))
  } else {
    card.append(el('p', 'small', t('saves.empty')))
  }

  const row = el('div', 'btn-row slot-buttons')
  if (!here) {
    const open = button(view.empty ? t('saves.start') : t('saves.open'))
    open.addEventListener('click', () => void garage.open(view.slot))
    if (!view.damaged) row.append(open)
  }
  if (!view.empty && !view.unread) {
    row.append(
      twoTap(t('saves.delete'), t('saves.deleteSure'), () => {
        void (async () => {
          if (here) garage.stop()
          await deleteSlot(view.slot)
          // The slot's career photos go with it.
          await clearSlotPhotos(view.slot)
          // Deleting the open slot starts a fresh garage in it.
          if (here) location.reload()
          else onDeleted()
        })()
      }),
    )
  }
  if (row.childElementCount) card.append(row)
  return card
}

// ── Cloud backup ──

/** One side of the choice between two games: a line for each slot with something in it. */
function cloudSide(title: string, saves: readonly (GarageSave | null)[]): HTMLElement {
  const side = el('div', 'cloud-side')
  side.append(el('p', 'setting-label', title))
  saves.forEach((save, i) => {
    if (!save || !hasProgress(save)) return
    const sum = slotSummary(save)
    const parts = [tf('saves.slot', { n: String(i + 1) }), tf('saves.line', { cls: className(sum.cls), year: String(sum.year) })]
    if (save.career) parts.push(tf('career.money', { n: num(Math.round(save.career.money)) }))
    side.append(el('p', 'small', parts.join(' · ')))
  })
  return side
}

function cloudBlock(garage: Garage, cloud: Cloud, here: () => (GarageSave | null)[]): HTMLElement {
  const wrap = el('div', 'cloud-block')
  wrap.id = 'saves-cloud'
  const head = el('h3', 'saves-sub cloud-head')
  const body = el('div', 'cloud-body')
  const copyNote = el('p', 'small')
  copyNote.setAttribute('aria-live', 'polite')
  function draw(): void {
    const c = cloud.state
    head.replaceChildren(t('saves.cloudTitle'), ' ', el('span', 'small cloud-status', cloud.status()))
    const row = el('div', 'btn-row cloud-switch')
    row.setAttribute('role', 'group')
    row.setAttribute('aria-label', t('saves.cloudSwitch'))
    for (const on of [true, false]) {
      const b = button(on ? t('saves.cloudOn') : t('saves.cloudOff'), 'btn')
      b.setAttribute('aria-pressed', String(c.on === on))
      b.addEventListener('click', () => cloud.setOn(on))
      row.append(b)
    }
    const parts: HTMLElement[] = [el('p', 'small cloud-info', cloud.info()), row]
    const other = c.on && cloud.error === 'newer' ? cloud.there : null
    if (other) {
      const get = twoTap(t('saves.cloudGet'), t('saves.cloudFindSure'), () => void bring(cloud.state.code ?? '', copyNote), 'btn')
      const keep = twoTap(t('saves.cloudKeep'), t('saves.cloudKeepSure'), () => cloud.keep(), 'btn')
      const theirs = other.savedAt ? tf('saves.cloudThereSent', { when: whenText(other.savedAt) }) : t('saves.cloudThere')
      const side = other.saves ? cloudSide(theirs, other.saves) : el('p', 'small', t('saves.cloudUnknown'))
      const choose = el('div', 'btn-row cloud-choice')
      choose.append(get, keep)
      parts.push(side, cloudSide(t('saves.cloudHere'), here()), choose)
    }
    if (c.code) {
      const shown = showCloudCode(c.code)
      const code = el('div', 'cloud-code')
      const copy = button(t('saves.cloudCopy'))
      copy.addEventListener('click', () => {
        void copyText(shown).then((ok) => (copyNote.textContent = ok ? t('saves.cloudCopied') : t('saves.copyFailed')))
      })
      code.append(el('span', 'small', t('saves.cloudCode')), el('strong', 'cloud-code-text', shown), copy)
      parts.push(code)
    }
    if (c.on && !other) {
      const now = button(t('saves.cloudNow'), 'btn')
      now.addEventListener('click', () => {
        now.disabled = true
        cloud.now()
      })
      const r = el('div', 'btn-row')
      r.append(now)
      parts.push(r)
    }
    body.replaceChildren(...parts)
  }
  // Settings' Saves card listens too, so add to what is there.
  const before = cloud.onChange
  cloud.onChange = () => {
    before?.()
    draw()
  }
  draw()

  // Restore from cloud, and Get that game: all three slots come back, then the page reloads into them.
  async function bring(code: string, note: HTMLElement): Promise<void> {
    note.className = 'small'
    note.textContent = t('saves.cloudLoading')
    const found = await cloud.find(code)
    if (!found.ok) {
      note.className = 'small hot-text'
      note.textContent = found.reason
      return
    }
    let saves: Awaited<ReturnType<typeof readGarages>>
    try {
      // Someone else's data until every slot's code passes decodeSaveCode.
      saves = await readGarages(found.backup)
    } catch (err) {
      note.className = 'small hot-text'
      note.textContent = errorText(err)
      return
    }
    garage.stop()
    let ok = true
    for (let i = 0; i < saves.length; i++) {
      const save = saves[i]
      if (save) ok = (await writeSlot((i + 1) as SlotNo, save)) && ok
    }
    if (!ok) {
      note.className = 'small hot-text'
      note.textContent = t('saves.cloudLoadFailed')
      return
    }
    // The open slot has nothing in it, but another came back: open that one, so the career is on the start screen.
    const back = saves.findIndex((s) => s)
    if (back >= 0 && !saves[garage.slot - 1] && !hasProgress(garage.current())) setActiveSlot((back + 1) as SlotNo)
    cloud.adopt(code, found.savedAt, saves)
    location.reload()
  }

  const input = el('input', 'code-line')
  input.id = 'cloud-code-in'
  input.placeholder = 'XXXX-XXXX-XXXX-XXXX'
  input.autocomplete = 'off'
  input.spellcheck = false
  input.setAttribute('autocapitalize', 'characters')
  const label = el('label', 'setting-label', t('saves.cloudFindLabel'))
  label.htmlFor = input.id
  const note = el('p', 'small')
  note.setAttribute('aria-live', 'polite')
  const find = twoTap(t('saves.cloudFind'), t('saves.cloudFindSure'), () => void bring(input.value, note), 'btn')
  const findRow = el('div', 'btn-row')
  findRow.append(find)
  wrap.append(head, body, copyNote, el('p', 'small', t('saves.cloudFindLead')), label, input, findRow, note)
  return wrap
}

/**
 * Settings (settings.ts) shows the saves as their own page: it sets how that
 * page opens, so anything that sends the player to the saves (the backup
 * reminder, a row on the Saves card) brings it up first.
 */
export type SavesPart = 'phone' | 'code' | 'cloud'
let savesOpener: (part: SavesPart) => void = () => {}
export function setSavesOpener(fn: (part: SavesPart) => void): void {
  savesOpener = fn
}
export function openSaves(part: SavesPart = 'phone'): void {
  savesOpener(part)
}

export function savesPanel(garage: Garage, cloud: Cloud): HTMLElement {
  const box = el('section', 'panel saves')
  box.id = 'saves'
  box.append(el('h2', '', t('saves.title')), el('p', 'lead', t('saves.lead')))

  // Slots.
  const views = garage.slots.map((v) => ({ ...v }))
  const list = el('ul', 'slot-list')
  function drawSlots(): void {
    list.replaceChildren(
      ...views.map((v) =>
        slotCard(v, garage, () => {
          views[v.slot - 1] = { slot: v.slot, empty: true, damaged: false, savedAt: 0, save: null }
          drawSlots()
        }),
      ),
    )
  }

  // How the last save went.
  const statusLine = el('p', 'small save-status')
  statusLine.setAttribute('aria-live', 'polite')
  function drawStatus(s: SaveStatus): void {
    statusLine.className = `small save-status${s.kind === 'failed' || s.kind === 'readOnly' ? ' hot-text' : ''}`
    statusLine.textContent =
      s.kind === 'saved' ? tf('saves.status.saved', { when: whenText(s.at) })
      : s.kind === 'failed' ? t('saves.status.failed')
      : s.kind === 'readOnly' ? tf(s.unread ? 'saves.status.unread' : 'saves.status.readOnly', { n: String(garage.slot) })
      : t('saves.status.idle')
  }
  garage.onStatus((s) => {
    drawStatus(s)
    drawSlots()
  })
  // Keep "saved 2 min ago" honest while the page stays open.
  window.setInterval(() => drawStatus(garage.status()), 60_000)

  const keptLine = el('p', 'small')
  async function drawKept(): Promise<void> {
    const kept = await storageProtected()
    keptLine.className = kept === false ? 'small warm-text' : 'small'
    keptLine.textContent = kept === true ? t('saves.kept') : kept === false ? t('saves.mayClear') : t('saves.keptUnknown')
  }

  // Backups.
  const backupLine = el('p', 'small')
  const drawBackup = () => (backupLine.textContent = backupText(lastBackupAt()))
  const backupNote = el('p', 'small')
  backupNote.setAttribute('aria-live', 'polite')
  const code = codeBox(t('saves.codeLabel'), 'save-code-out')
  const copy = button(t('saves.copy'), 'btn')
  copy.id = 'save-copy'
  copy.addEventListener('click', () => {
    void (async () => {
      copy.disabled = true
      const text = await encodeSaveCode(garage.current())
      code.box.value = text
      code.wrap.hidden = false
      const ok = await copyText(text)
      if (ok) markBackedUp()
      backupNote.textContent = ok ? t('saves.copied') : t('saves.copyFailed')
      if (!ok) code.box.focus()
      drawBackup()
      copy.disabled = false
    })()
  })
  const file = button(t('saves.file'), 'btn')
  file.addEventListener('click', () => {
    void (async () => {
      file.disabled = true
      const result = await saveBackupFile(await encodeSaveCode(garage.current()))
      if (result === 'shared' || result === 'downloaded') markBackedUp()
      backupNote.textContent = t(`saves.file.${result}` as StringKey)
      drawBackup()
      file.disabled = false
    })()
  })
  const backupRow = el('div', 'btn-row')
  backupRow.append(copy, file)

  // Loading a garage.
  const n = String(garage.slot)
  const paste = pasteBox(t('saves.pasteLabel'), 'save-code-in')
  const loadNote = el('p', 'small')
  loadNote.setAttribute('aria-live', 'polite')
  async function loadText(text: string): Promise<void> {
    loadNote.className = 'small'
    loadNote.textContent = t('saves.checking')
    try {
      const save = await decodeSaveCode(text)
      if (!(await garage.replace(save))) {
        loadNote.className = 'small hot-text'
        loadNote.textContent = tf('saves.loadFailed', { n })
      }
    } catch (err) {
      loadNote.className = 'small hot-text'
      loadNote.textContent = errorText(err)
    }
  }
  const load = twoTap(tf('saves.load', { n }), tf('saves.loadSure', { n }), () => void loadText(paste.box.value), 'btn')
  const fileInput = el('input')
  fileInput.type = 'file'
  fileInput.accept = '.txt,text/plain'
  fileInput.className = 'visually-hidden'
  fileInput.id = 'save-file-in'
  fileInput.tabIndex = -1
  const fromFile = button(t('saves.loadFile'), 'btn')
  fromFile.addEventListener('click', () => fileInput.click())
  fileInput.addEventListener('change', () => {
    const f = fileInput.files?.[0]
    fileInput.value = ''
    if (!f) return
    void (async () => {
      const text = await readBackupFile(f)
      if (text === null) {
        loadNote.className = 'small hot-text'
        loadNote.textContent = t('saves.fileTooBig')
        return
      }
      // Show what was in the file and let the player confirm with the Load button.
      paste.box.value = text
      loadNote.className = 'small'
      loadNote.textContent = tf('saves.fileRead', { n })
      load.focus()
    })()
  })
  const loadRow = el('div', 'btn-row')
  loadRow.append(load, fromFile, fileInput)

  const codeHead = el('h3', 'saves-sub', t('saves.backupTitle'))
  codeHead.id = 'saves-code'
  box.append(
    el('h3', 'saves-sub', t('saves.phoneTitle')), list, statusLine, keptLine,
    codeHead, el('p', 'small', t('saves.backupLead')), backupLine, backupRow, backupNote, code.wrap,
    el('h4', 'saves-subsub', t('saves.loadTitle')), el('p', 'small', tf('saves.loadLead', { n })), paste.wrap, loadRow, loadNote,
    cloudBlock(garage, cloud, () => views.map((v) => (v.slot === garage.slot ? garage.current() : v.save))),
  )
  drawSlots()
  drawStatus(garage.status())
  drawBackup()
  void drawKept()
  return box
}

// ── The reminder ──

/** The quiet bar at the top of the page, or null when no backup is due. */
export function backupReminder(garage: Garage): HTMLElement | null {
  const last = lastBackupAt()
  if (!backupReminderDue(worthBackingUp(garage.current()), last, Date.now())) return null
  const bar = el('aside', 'save-banner')
  bar.setAttribute('aria-label', t('remind.label'))
  const days = backupAgeDays(last, Date.now())
  bar.append(el('p', '', days === null ? t('remind.never') : tf('remind.days', { n: String(days) })))
  const row = el('div', 'btn-row')
  const now = button(t('remind.now'), 'btn')
  now.addEventListener('click', () => {
    bar.remove()
    openSaves('code')
    const copy = document.getElementById('save-copy')
    if (copy) reveal(copy, { behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'center' })
    copy?.focus({ preventScroll: true })
  })
  const later = button(t('remind.later'), 'btn')
  later.addEventListener('click', () => bar.remove())
  row.append(now, later)
  bar.append(row)
  return bar
}

// ── Sharing a build ──

export function shareBuildBlock(store: BuildStore): HTMLElement {
  const box = el('details', 'share-build')
  box.append(el('summary', '', t('share.title')), el('p', 'small', t('share.lead')))
  const note = el('p', 'small')
  note.setAttribute('aria-live', 'polite')
  const out = codeBox(t('share.codeLabel'), 'build-code-out')
  const copy = button(t('share.copy'), 'btn')
  copy.addEventListener('click', () => {
    void (async () => {
      const text = await encodeBuildCode(store.build())
      out.box.value = text
      out.wrap.hidden = false
      const ok = await copyText(text)
      note.className = 'small'
      note.textContent = ok ? t('share.copied') : t('saves.copyFailed')
      if (!ok) out.box.focus()
    })()
  })
  const paste = pasteBox(t('share.pasteLabel'), 'build-code-in')
  const load = button(t('share.load'), 'btn')
  load.addEventListener('click', () => {
    void (async () => {
      try {
        const b = await decodeBuildCode(paste.box.value)
        store.setClass(b.cls)
        store.setBuild(b, 'part')
        paste.box.value = ''
        note.className = 'small'
        note.textContent = tf('share.loaded', { cls: className(b.cls).toLowerCase() })
      } catch (err) {
        note.className = 'small hot-text'
        note.textContent = errorText(err)
      }
    })()
  })
  const row = el('div', 'btn-row')
  row.append(copy)
  const loadRow = el('div', 'btn-row')
  loadRow.append(load)
  box.append(row, out.wrap, paste.wrap, el('p', 'small', t('share.replaces')), loadRow, note)
  return box
}
