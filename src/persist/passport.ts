/**
 * The Longlight Passport (https://longlight.games/passport), a studio piece.
 *
 * The Passport collects a small "stamp" from every Longlight game: its name, version and a few
 * headline numbers. This builds Bump Stop's stamp from the career and keeps it in localStorage under
 * `bumpstop.passport` (the garage itself lives in IndexedDB, but the bridge page,
 * public/passport-stamp.html, can only read localStorage). The Passport opens that page in a hidden
 * frame to read it; the "Add to Longlight Passport" button in Settings sends the same stamp by link.
 *
 * Numbers only: never a team, driver or truck name. `career_complete` = the first Long One won.
 * The stamp is not a save: it is rebuilt from the career after every autosave (ui/garage.ts).
 * passportStamp.ts beside this file is the studio kit, copied in (one line made safe for strict
 * index checks: `bytes[i] ?? 0`).
 */
import { t, tf } from '../data/strings'
import type { CareerState } from '../sim/career'
import { makeStamp, openPassport, passportSupported, saveStamp, type PassportStamp, type PassportStat } from './passportStamp'

const KEY = 'bumpstop.passport'
let last = ''

const whole = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.floor(v) : 0)

/** The stamp for a career, or null when the garage hasn't started one. */
export function careerStamp(career: CareerState | null): PassportStamp | null {
  if (!career) return null
  const s = career.stats
  const longOne = Array.isArray(career.longOne) ? career.longOne.length : 0
  const stats: PassportStat[] = [{ id: 'raids', label: t('passport.raids'), value: whole(s?.raids) }]
  const more: [string, string, number][] = [
    ['wins', t('passport.wins'), whole(s?.wins)],
    ['podiums', t('passport.podiums'), whole(s?.podiums)],
    ['long_one', t('passport.longOne'), longOne],
    ['contracts', t('passport.contracts'), whole(s?.contracts)],
    ['rep', t('passport.rep'), whole(career.rep)],
  ]
  for (const [id, label, value] of more) if (value) stats.push({ id, label, value })
  return makeStamp({
    game: 'bumpstop',
    // The build fills in __GAME_VERSION__ (vite.config.ts); plain tests have none.
    ver: typeof __GAME_VERSION__ === 'string' ? __GAME_VERSION__ : '0.0.0.0',
    headline: tf('passport.headline', { season: String(whole(career.season) + 1), year: String(whole(career.year)) }),
    stats: stats.slice(0, 6),
    flags: longOne ? ['career_complete'] : [],
  })
}

/** After each autosave: keep the stamp for the bridge page, writing only when it changed. */
export function syncPassport(career: CareerState | null): void {
  try {
    const s = careerStamp(career)
    if (!s) return
    const j = JSON.stringify(s)
    if (j !== last && saveStamp(KEY, s)) last = j
  } catch {
    // drive on
  }
}

/** Can this browser open the Passport? */
export const canOpenPassport = (): boolean => passportSupported()

/** The stamp the last autosave kept on this phone, if it is Bump Stop's. */
export function storedStamp(): PassportStamp | null {
  try {
    const o = JSON.parse(localStorage.getItem(KEY) ?? 'null') as PassportStamp | null
    return o && o.game === 'bumpstop' && Array.isArray(o.stats) ? o : null
  } catch {
    return null
  }
}

/** The Settings button: open the Passport with the stamp the garage keeps, straight from the tap. False when there's none yet. */
export function openStoredPassport(): boolean {
  const s = storedStamp()
  if (!s) return false
  openPassport(s).catch(() => undefined)
  return true
}
