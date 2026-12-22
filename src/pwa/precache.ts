/**
 * What the offline copy keeps (plan PR 12). Pure, so the build step and the
 * tests share it. The build (`bumpStopServiceWorker` in vite.config.ts)
 * lists every file in dist/, keeps the ones below, and names the cache after
 * a hash of their contents, so a new deploy gets a fresh cache and the old
 * one goes.
 *
 * Every cache this game makes starts `bumpstop-` (checked free in studio
 * section 5), and the worker only ever deletes caches with that prefix:
 * other Longlight games may share the origin (jxstrr0.github.io), and their
 * offline copies are theirs.
 *
 * Adapted from Laminar src/pwa/precache.ts (26 November 2026).
 */

/** Every cache name starts with this. */
export const CACHE_PREFIX = 'bumpstop-'

/** The cache for one build: `bumpstop-` plus the first 10 characters of its hash. */
export function cacheName(hash: string): string {
  return `${CACHE_PREFIX}${hash.slice(0, 10)}`
}

/**
 * The full-detail truck models and newer bodies (`models/truck-<class>.glb.gz`
 * and `models/body-<class>-<year>.glb.gz`, not the `-lite` ones). They're the
 * biggest files in the game, and a phone on the Lite graphics tier never
 * draws them, so they aren't fetched up front: the worker keeps each one the
 * first time the game loads it instead.
 */
export function isFullTruckModel(path: string): boolean {
  return /(^|\/)models\/(truck|body)-[a-z0-9]+(-\d+)?\.glb\.gz$/.test(path)
}

/**
 * The files to fetch when the worker installs, from every path in dist/
 * (forward slashes, relative). Nearly everything goes in up front, the
 * scenery and the lite truck models included (about 2 MB of models), so a
 * truck you've never looked at still shows with no signal: in lite detail
 * until its full model has been seen once online (`loadScene` in
 * src/render/truckModel.ts falls back to it). Left out: the full truck
 * models (see above), the worker itself, the CNAME file, source maps and
 * the older `.woff` fonts (every phone that runs the game reads `.woff2`).
 */
export function precacheList(paths: readonly string[]): string[] {
  return paths
    .filter((p) => p !== 'sw.js' && p !== 'CNAME' && p !== 'og.jpg')
    .filter((p) => !p.endsWith('.map') && !p.endsWith('.woff'))
    .filter((p) => !isFullTruckModel(p))
    .slice()
    .sort()
}

/**
 * The big files (sounds, music, models) a new version copies from the last
 * one's cache when they haven't changed, instead of downloading them again.
 * The build writes a fingerprint for each into dist/sw.js.
 */
export function isBigFile(path: string): boolean {
  return /\.(mp3|glb\.gz)$/.test(path)
}

/** Old caches to delete when a new worker takes over: ours only, never another game's. */
export function staleCaches(names: readonly string[], current: string): string[] {
  return names.filter((n) => n.startsWith(CACHE_PREFIX) && n !== current)
}
