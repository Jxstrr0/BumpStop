/**
 * Shakedown, the daily: the day's truck and road, and the score. Pure: the
 * screen hands in the phone's calendar day as `YYYY-MM-DD`. There is no luck
 * in it, so the same tune goes the same distance on every phone.
 */
import { KITS, TUNE, type AxleSettings, type TruckBuild } from '../data/kit'
import type { Rig } from '../data/rigs'
import { FAULTS, SHAKEDOWN, type FaultPart, type ShakedownDay } from '../data/shakedown'
import { SHAKEDOWN_DAYS } from '../data/shakedownDays'
import { minPressure, partIn, stockBuild, tidyBuild } from './build'

/** The lowest and highest a setting goes on this truck. */
export function settingSpan(b: TruckBuild, setting: keyof AxleSettings): readonly [number, number] {
  const ranges = KITS[b.cls].ranges
  const clicks = partIn(b, 'dampers').clicks
  switch (setting) {
    case 'compLow':
    case 'compHigh':
    case 'rebound':
      return [-clicks[setting], clicks[setting]]
    case 'antiRoll':
      return partIn(b, 'antiRoll').adjustable ? [-TUNE.antiRollPositions, TUNE.antiRollPositions] : [0, 0]
    case 'tirePressure':
      return [minPressure(b), ranges.tirePressure.max]
    default:
      return [ranges[setting].min, ranges[setting].max]
  }
}

/** The day's truck with its settings right: the class's stock build, on dampers and bars that adjust. */
export function sortedTruck(day: Pick<ShakedownDay, 'cls' | 'dampers' | 'tires'>): TruckBuild {
  const b = stockBuild(day.cls)
  b.parts = { ...b.parts, dampers: day.dampers, tires: day.tires, antiRoll: 'adjustableBars' }
  return tidyBuild(b)
}

/** The day's truck as it's handed over. */
export function handedTruck(day: Pick<ShakedownDay, 'cls' | 'dampers' | 'tires' | 'faults'>): TruckBuild {
  const b = sortedTruck(day)
  for (const id of day.faults) {
    for (const f of FAULTS[id] as readonly FaultPart[]) {
      const [lo, hi] = settingSpan(b, f.setting)
      for (const axle of f.axle === 'both' ? (['front', 'rear'] as const) : [f.axle]) b[axle][f.setting] = lo + f.at * (hi - lo)
    }
  }
  return tidyBuild(b)
}

export function shakedownRig(day: Pick<ShakedownDay, 'road' | 'start'>): Rig {
  return {
    id: 'course:shakedown',
    pieces: day.road.map(([ground, length, pace]) => ({ ground, length, pace })),
    startSpeed: day.start / 3.6,
    speedStep: SHAKEDOWN.speedStep / 3.6,
    maxLaps: SHAKEDOWN.maxLaps,
  }
}

const DAY_KEY = /^(\d{4})-(\d{2})-(\d{2})$/

/** Days since 1 March of year 0 (the usual civil calendar sum), so two dates can be told apart without a clock. */
function dayCount(key: string): number | null {
  const m = DAY_KEY.exec(key)
  if (!m) return null
  const month = Number(m[2])
  const y = Number(m[1]) - (month <= 2 ? 1 : 0)
  return 365 * y + Math.floor(y / 4) - Math.floor(y / 100) + Math.floor(y / 400) + Math.floor((153 * ((month + 9) % 12) + 2) / 5) + Number(m[3]) - 1
}

/** The day's number, counting from 1, or null when the phone's date is before the first one. */
export function shakedownNumber(key: string): number | null {
  const n = dayCount(key)
  if (n === null) return null
  const number = n - (dayCount(SHAKEDOWN.firstDay) as number) + 1
  return number >= 1 ? number : null
}

/** The checked day for a number. The list starts over when it runs out. */
export function shakedownDay(number: number): ShakedownDay {
  return SHAKEDOWN_DAYS[(number - 1) % SHAKEDOWN_DAYS.length] as ShakedownDay
}

export type Medal = 'gold' | 'silver' | 'bronze'

/** How far each medal needs, to 10 m. */
export function medalMarks(day: ShakedownDay): Record<Medal, number> {
  const gold = day.best * SHAKEDOWN.gold
  const at = (share: number) => Math.floor((day.handed + share * (gold - day.handed)) / 10) * 10
  return { gold: at(1), silver: at(SHAKEDOWN.silver), bronze: at(SHAKEDOWN.bronze) }
}

export function medalFor(day: ShakedownDay, distance: number): Medal | null {
  const marks = medalMarks(day)
  return (['gold', 'silver', 'bronze'] as const).find((m) => distance >= marks[m]) ?? null
}
