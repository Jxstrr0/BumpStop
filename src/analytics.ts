/**
 * Anonymous play counts (1.48.0.0, Kelbo, 11 December 2026: see how people
 * really play, the same way Prairie Engine Works does). Short notes go to
 * PostHog (the studio's analytics service, stored in the United States) in
 * its cookieless mode: nothing is stored on the phone for it, no id is made
 * here, and PostHog throws the IP address away and tells visits apart with a
 * code that changes every day. There is no SDK: each batch of notes is one
 * small POST this file builds itself, so what leaves the phone is exactly
 * what is written here. No screen recordings, no autocapture.
 *
 * What a note may carry: its name, the game version, seconds played, the
 * kind of device, and a few plain facts about what just happened. A finished
 * raid and `$pageleave` also say how the 3D ran (`smoothFacts`): "smooth",
 * "okay" or "slow", and the graphics tier. Never a frame count. `clean`
 * lets through numbers, true or false and short plain words only. Never a
 * save, a save, backup or cloud code, a truck build code, a name or anything
 * typed, and never an id.
 *
 * Off on itch.io (`onItch`), off on any address but bumpstop.longlight.games
 * (a local copy, a preview), and off when the player switches it off in
 * Settings › Help and about › Play counts. That choice lives in this phone's
 * own key, `bumpstop.analytics` ("off" only; removed when switched back on).
 * Like `bumpstop.cloud` it is not a save key: never in a slot, a save code,
 * a backup file or the cloud copy.
 *
 *   track(name, props)   queue a note (sent 1.5 s later, several at once)
 *   startPlayCounts()    the page listeners and the first $pageview
 *   playCountsOn / setPlayCounts / playCountsShown   the Settings switch
 *
 * The studio's privacy page (https://longlight.games/privacy.html) says all
 * of this in plain words: keep the two in step.
 *
 * Adapted from Prairie Engine Works src/app/analytics.js (11 December 2026).
 */

import { smoothFacts } from './render/tiers'

/** PostHog's public project token: it can only send notes, never read them. */
export const AN_TOKEN = 'phc_pu8YscfDveLzvjrL9YFFZUVsnMKpKj5unJZwBQKvpbAP'
export const AN_URL = 'https://us.i.posthog.com/i/v0/e/'
/** The one address notes are ever sent from (CLAUDE.md: never to move). */
export const AN_HOST = 'bumpstop.longlight.games'
/** This phone's choice: "off" when switched off, nothing at all while on. Not a save key. */
export const AN_KEY = 'bumpstop.analytics'
/** Notes go out together 1.5 s after the first; at most 400 a visit, so a loop can't flood the free plan. */
const AN_WAIT = 1500
const AN_MAX = 400

type Value = number | boolean | string
type Props = Record<string, Value>
interface Note {
  event: string
  properties: Props
  timestamp: string
}

const queue: Note[] = []
let sent = 0
let timer: ReturnType<typeof setTimeout> | 0 = 0
let base: Props | null = null

function local(): Storage | undefined {
  try {
    return globalThis.localStorage
  } catch {
    return undefined
  }
}

/** An itch.io copy (its pages and the files it serves): never sends, and shows no switch. */
export function onItch(host: string = globalThis.location?.hostname ?? ''): boolean {
  return /(^|\.)(itch\.zone|itch\.io|hwcdn\.net)$/.test(host)
}

/** What this phone chose: anything but "off" (or no storage at all) reads as on. */
export function playCountsPref(storage: Pick<Storage, 'getItem'> | undefined = local()): 'on' | 'off' {
  try {
    return storage?.getItem(AN_KEY) === 'off' ? 'off' : 'on'
  } catch {
    return 'on'
  }
}

/** Is a note sent from this address with this choice? Only the live address, never itch, never when off. */
export function shouldSend(host: string, pref: 'on' | 'off'): boolean {
  return host === AN_HOST && !onItch(host) && pref !== 'off'
}

export function playCountsOn(): boolean {
  return shouldSend(globalThis.location?.hostname ?? '', playCountsPref())
}

/** The Settings switch shows everywhere but itch (on a preview it shows, but nothing is sent). */
export function playCountsShown(host: string = globalThis.location?.hostname ?? ''): boolean {
  return !onItch(host)
}

/** The Settings switch: On is the default and stores nothing; Off is remembered and drops anything waiting. */
export function setPlayCounts(on: boolean, storage: Pick<Storage, 'setItem' | 'removeItem'> | undefined = local()): void {
  try {
    if (on) storage?.removeItem(AN_KEY)
    else {
      queue.length = 0
      storage?.setItem(AN_KEY, 'off')
    }
  } catch {
    // Storage refused: the choice lasts until the page closes.
    if (!on) queue.length = 0
  }
}

/** Only plain facts leave: a finite number, true or false, or a short word of letters, digits, spaces and . : + - _ */
export function clean(p: unknown): Props {
  const out: Props = {}
  if (!p || typeof p !== 'object') return out
  for (const k of Object.keys(p)) {
    const v = (p as Record<string, unknown>)[k]
    if (!/^[a-z_]{1,24}$/.test(k)) continue
    if (typeof v === 'boolean' || (typeof v === 'number' && Number.isFinite(v))) out[k] = v
    else if (typeof v === 'string' && /^[\w .:+-]{1,40}$/.test(v)) out[k] = v
  }
  return out
}

/** A note's name: lower-case words joined by _, PostHog's own names starting with $. */
export function goodName(name: string): boolean {
  return /^\$?[a-z_]{1,32}$/.test(name)
}

/** An address with everything after the path cut off, so nothing in a query or a # can ride along. */
export function bareUrl(u: string): string {
  try {
    const x = new URL(u)
    return x.origin + x.pathname
  } catch {
    return ''
  }
}

/** The facts every note shares, worked out once: where the game is, the kind of device, how it was reached. */
function baseFacts(): Props {
  if (base) return base
  const ua = navigator.userAgent || ''
  const ref = bareUrl(document.referrer)
  let tz = ''
  try {
    tz = Intl.DateTimeFormat().resolvedOptions().timeZone || ''
  } catch {
    // No time zone to give.
  }
  let pwa = false
  try {
    pwa = window.matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true
  } catch {
    // Not a home-screen copy, as far as we can tell.
  }
  base = {
    // Cookieless: PostHog makes the daily code itself.
    distinct_id: '$posthog_cookieless',
    $cookieless_mode: true,
    $process_person_profile: false,
    $lib: 'longlight-lite',
    token: AN_TOKEN,
    $host: location.host,
    $pathname: location.pathname,
    $current_url: location.origin + location.pathname,
    // PostHog needs the browser's own description to make the daily code, then drops it.
    $raw_user_agent: ua,
    $timezone: tz,
    $browser_language: navigator.language || '',
    $device_type: /iPad|Tablet/i.test(ua) ? 'Tablet' : /Mobi|iPhone|iPod|Android/i.test(ua) ? 'Mobile' : 'Desktop',
    $os: /iPhone|iPad|iPod/.test(ua) ? 'iOS' : /Android/.test(ua) ? 'Android' : /Windows/.test(ua) ? 'Windows' : /CrOS/.test(ua) ? 'Chrome OS' : /Mac OS X/.test(ua) ? 'Mac OS X' : /Linux/.test(ua) ? 'Linux' : '',
    $browser: /Edg\//.test(ua) ? 'Microsoft Edge' : /Firefox\/|FxiOS/.test(ua) ? 'Firefox' : /Chrome\/|CriOS/.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : '',
    $screen_width: screen.width,
    $screen_height: screen.height,
    $viewport_width: innerWidth,
    $viewport_height: innerHeight,
    $referrer: ref || '$direct',
    $referring_domain: ref ? new URL(ref).hostname : '$direct',
    site: AN_HOST,
    version: __GAME_VERSION__,
    pwa,
  }
  return base
}

/** Send what is waiting: a beacon when the page is going away (it outlives the page), else one POST. */
function send(beacon = false): void {
  if (timer) clearTimeout(timer)
  timer = 0
  if (!queue.length) return
  const body = JSON.stringify({ api_key: AN_TOKEN, batch: queue.splice(0), sent_at: new Date().toISOString() })
  try {
    if (beacon && navigator.sendBeacon) {
      navigator.sendBeacon(AN_URL, new Blob([body], { type: 'text/plain' }))
      return
    }
    fetch(AN_URL, { method: 'POST', body, headers: { 'Content-Type': 'text/plain' }, keepalive: true, credentials: 'omit' }).catch(() => {
      // Offline or blocked: the notes are dropped, never kept.
    })
  } catch {
    // Same: dropped.
  }
}

/** Queue a note. Does nothing off the live address, on itch, when switched off, or past 400 a visit. */
export function track(name: string, props?: Record<string, unknown>): void {
  try {
    if (!playCountsOn() || sent >= AN_MAX || !goodName(name)) return
    sent++
    const p: Props = Object.assign(clean(props), baseFacts())
    p.played_s = Math.round(performance.now() / 1000)
    queue.push({ event: name, properties: p, timestamp: new Date().toISOString() })
    if (!timer) timer = setTimeout(() => send(), AN_WAIT)
  } catch {
    // A note is never worth stopping the game for.
  }
}

/**
 * Called once at boot: the Support Longlight links, sending whatever waits
 * when the game is put away, the $pageleave, and the first $pageview.
 */
export function startPlayCounts(): void {
  // The Support Longlight links (Settings' foot and a raid's final results).
  document.addEventListener('click', (e) => {
    const a = e.target instanceof Element ? e.target.closest('a[href^="https://longlight.games/support"]') : null
    if (a) track('support_tapped', { from: a.closest('.settings') ? 'settings' : a.closest('.raid') ? 'raid_final' : 'other' })
  }, true)
  // A phone often never says goodbye: send what is waiting whenever the game is put away.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') send(true)
  })
  window.addEventListener('pagehide', () => {
    track('$pageleave', smoothFacts())
    send(true)
  })
  track('$pageview')
}
