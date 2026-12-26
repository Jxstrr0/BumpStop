/**
 * Shakedown's log: the days played, their runs, and the tuning on today's
 * truck. It has a key of its own on this phone, `bumpstop.daily`: never in a
 * save, a code, a backup file or the cloud copy. Storage can hold anything,
 * so every read rebuilds the log field by field, and a damaged one starts
 * empty instead of stopping the game.
 */
import { AXLE_KEYS, type AxleSettings } from '../data/kit'
import { SHAKEDOWN } from '../data/shakedown'
import { FAILURE_KINDS, type FailureKind } from '../data/wear'
import { phoneStorage } from './phoneStorage'

const KEY = 'bumpstop.daily'
/** Days kept, newest first: plenty for the streak. */
const KEEP = 400

export interface DailyRun {
  /** Metres driven. */
  distance: number
  /** The lap it ended on. */
  lap: number
  /** What broke, and at which corner; null if it lasted the whole road. */
  broke: { kind: FailureKind; corner: number } | null
}

export interface DailyTune {
  front: AxleSettings
  rear: AxleSettings
}

export interface DailyEntry {
  runs: DailyRun[]
  /** The tuning on the truck between runs; missing means as handed over. */
  tune?: DailyTune
  /** A run was started and hasn't finished: it starts over with the same tuning. */
  running?: true
}

/** Every day played, by its number. */
export type DailyLog = Record<number, DailyEntry>

const real = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
const record = (v: unknown): Record<string, unknown> | null => (typeof v === 'object' && v !== null ? (v as Record<string, unknown>) : null)

function tidyRun(raw: unknown): DailyRun | null {
  const r = record(raw)
  if (!r || !real(r.distance) || r.distance < 0 || !Number.isInteger(r.lap)) return null
  const lap = r.lap as number
  if (lap < 1 || lap > SHAKEDOWN.maxLaps) return null
  if (r.broke === null) return { distance: r.distance, lap, broke: null }
  const b = record(r.broke)
  const kind = FAILURE_KINDS.find((k) => k === b?.kind)
  if (!b || !kind || !Number.isInteger(b.corner)) return null
  return { distance: r.distance, lap, broke: { kind, corner: Math.min(3, Math.max(-1, b.corner as number)) } }
}

function tidyAxle(raw: unknown): AxleSettings | null {
  const a = record(raw)
  if (!a || !AXLE_KEYS.every((k) => real(a[k]))) return null
  return Object.fromEntries(AXLE_KEYS.map((k) => [k, a[k]])) as unknown as AxleSettings
}

export function tidyDaily(raw: unknown): DailyLog {
  const out: DailyLog = {}
  const days = Object.entries(record(raw) ?? {}).filter(([n]) => /^[1-9]\d{0,5}$/.test(n))
  for (const [n, value] of days.slice(-KEEP)) {
    const e = record(value)
    if (!e || !Array.isArray(e.runs)) continue
    const entry: DailyEntry = { runs: e.runs.slice(0, SHAKEDOWN.runs).map(tidyRun).filter((r) => r !== null) }
    const t = record(e.tune)
    const front = tidyAxle(t?.front)
    const rear = tidyAxle(t?.rear)
    if (front && rear) entry.tune = { front, rear }
    if (e.running === true) entry.running = true
    out[Number(n)] = entry
  }
  return out
}

export function readDaily(storage: Pick<Storage, 'getItem'> | undefined = phoneStorage()): DailyLog {
  try {
    return tidyDaily(JSON.parse(storage?.getItem(KEY) ?? '{}'))
  } catch {
    return {}
  }
}

export function writeDaily(log: DailyLog, storage: Pick<Storage, 'setItem'> | undefined = phoneStorage()): void {
  try {
    storage?.setItem(KEY, JSON.stringify(log))
  } catch {
    // Nowhere to keep it: today's runs still count until the page closes.
  }
}

/** The run that counts: the farthest, and the earliest of any that tie, so lasting in fewer runs wins. */
export function bestRun(e: DailyEntry | undefined): { run: DailyRun; n: number } | null {
  let best: { run: DailyRun; n: number } | null = null
  e?.runs.forEach((run, i) => {
    if (!best || run.distance > best.run.distance) best = { run, n: i + 1 }
  })
  return best
}

/** Three runs made, or the truck lasted the whole road. */
export function dayOver(e: DailyEntry | undefined): boolean {
  return !!e && (e.runs.length >= SHAKEDOWN.runs || e.runs.some((r) => r.broke === null))
}

/** Days in a row with a run made, up to today or, with today still open, yesterday. */
export function dailyStreak(log: DailyLog, today: number): number {
  const played = (n: number) => (log[n]?.runs.length ?? 0) > 0
  let n = played(today) ? today : today - 1
  let count = 0
  while (played(n)) {
    count += 1
    n -= 1
  }
  return count
}
