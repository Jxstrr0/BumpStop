/**
 * The rigs' last-run lines (plan PR 8): the shape kept in the save's `ghosts`
 * record under `<class>:<rig>` (maybe after a career scope), and the check a
 * stored one passes before the shop draws it as the ghost line.
 *
 * A save code can come from anyone, so nothing here trusts a number: lap
 * counts must be whole and within the rig's own laps (the live chart counts
 * up to them), and every list has a length limit (`SAVE.maxGhostPoints`).
 *
 * Pure: no DOM, no storage.
 */
import { RAID_TEST, RIGS, type RigId } from '../data/rigs'
import { SAVE } from '../data/save'
import type { RunHistory } from '../sim/laps'
import type { ShakerPoint } from '../sim/shaker'
import type { LapGhost } from './report'

/** The last run on a rig, kept for the ghost line and the report's comparison, and saved with the garage (plan PR 8). */
export type LapGhostRun = LapGhost & { history: RunHistory }
export type Ghost = LapGhostRun | { kind: 'shaker'; points: ShakerPoint[] }

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const isNums = (v: unknown): v is number[] => Array.isArray(v) && v.length <= SAVE.maxGhostPoints && v.every((x) => typeof x === 'number' && Number.isFinite(x))
/** No rig runs more laps than this, so a saved lap count past it can't be real. */
const LAP_CAP = Math.max(RAID_TEST.maxLaps, ...Object.values(RIGS).map((rig) => rig.maxLaps))
/** A whole lap count a real run could have saved: 0 to the rig's laps. */
const isLapCount = (v: unknown, maxLaps: number): boolean => Number.isInteger(v) && (v as number) >= 0 && (v as number) <= maxLaps
/** The most laps the rig in a last-run key (`<class>:<rig>`, maybe after a career scope) can run. */
export const keyMaxLaps = (key: string): number => {
  const rig = key.split(':').pop() ?? ''
  return rig in RIGS ? RIGS[rig as RigId].maxLaps : LAP_CAP
}

/**
 * A saved ghost, checked enough that the charts and the report can't trip
 * over it. Anything odd is dropped: a ghost is only there for comparing.
 * `maxLaps` is the rig's own lap count: a saved run can't have gone past it.
 */
export function readGhost(raw: unknown, maxLaps = LAP_CAP): Ghost | null {
  if (!isObj(raw)) return null
  if (raw.kind === 'shaker') {
    const ok = Array.isArray(raw.points) && raw.points.length <= SAVE.maxGhostPoints && raw.points.every((p) => isObj(p) && typeof p.freq === 'number' && Number.isFinite(p.freq) && isNums(p.body) && p.body.length === 2 && isNums(p.wheel) && p.wheel.length === 2)
    return ok ? (raw as Ghost) : null
  }
  if (raw.kind !== 'laps') return null
  const h = raw.history
  if (!isObj(h) || !(['distance', 'lap', 'oil', 'travel', 'wear'] as const).every((k) => isNums(h[k]))) return null
  // Lap counts drive the live chart's loop, so they must be whole numbers a rig could reach.
  if (!isLapCount(raw.brokenLap, maxLaps) || !isLapCount(raw.laps, maxLaps)) return null
  if (typeof raw.lastSpeed !== 'number' || !Number.isFinite(raw.lastSpeed) || typeof raw.stopped !== 'boolean') return null
  if (raw.landings !== undefined && !isNums(raw.landings)) return null
  if (raw.broken !== null && !isObj(raw.broken)) return null
  const tr = raw.trace
  if (tr !== null && !(isObj(tr) && isNums(tr.t) && isNums(tr.distance) && isObj(tr.channels))) return null
  return raw as Ghost
}
