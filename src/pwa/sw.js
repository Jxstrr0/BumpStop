/*
 * Bump Stop's offline worker (plan PR 12). The build (vite.config.ts,
 * bumpStopServiceWorker) puts this file at dist/sw.js with three lines in
 * front: the cache name for this build, the list of files to keep, and a
 * fingerprint for each big file.
 *
 * - Install: fetch every file in the list into this build's cache. Sounds,
 *   music and models that haven't changed are copied from the last version's
 *   cache instead of downloaded again: the build lists a fingerprint for
 *   each, and every cache keeps the list it was made with.
 * - Wait: a new version waits until the player taps Reload on the
 *   "new version" bar (src/pwa/register.ts), so a run or a raid in progress
 *   never swaps files under itself.
 * - Activate: delete this game's old caches. Only names that start
 *   `bumpstop-` are touched; other Longlight games can share the origin.
 * - Fetch: the page itself and every built file come from the cache, so the
 *   game opens with no signal. The full-detail truck models are added to
 *   the cache as the game loads them. Anything else goes to the network
 *   untouched.
 *
 * Adapted from Laminar src/pwa/sw.js (26 November 2026).
 */
const CACHE = self.__BUMPSTOP_CACHE__
const FILES = self.__BUMPSTOP_FILES__
const HASHES = self.__BUMPSTOP_HASHES__
const PREFIX = 'bumpstop-'
// Where a cache keeps the fingerprints it was made with (not a real file).
const HASH_LIST = 'kept-hashes.json'
// Match by address only. Servers add `Vary: Origin`, and the page's module
// scripts send an Origin header the install fetch didn't, so a strict match
// would miss every script and the game wouldn't open offline.
const MATCH = { ignoreVary: true }

self.addEventListener('install', (event) => {
  event.waitUntil(install())
})

async function install() {
  const cache = await caches.open(CACHE)
  const have = await copyUnchanged(cache).catch(() => new Set())
  // cache: 'reload' skips the browser's HTTP cache, so the files match this build.
  await cache.addAll(FILES.filter((f) => !have.has(f)).map((f) => new Request(f, { cache: 'reload' })))
  await cache.put(HASH_LIST, new Response(JSON.stringify(HASHES)))
}

/** Copy the big files that are the same as in an older version's cache; returns the ones copied. */
async function copyUnchanged(cache) {
  const done = new Set()
  for (const name of await caches.keys()) {
    if (!name.startsWith(PREFIX) || name === CACHE) continue
    const old = await caches.open(name)
    const list = await old.match(HASH_LIST)
    const had = list ? await list.json() : {}
    for (const f of Object.keys(HASHES)) {
      if (done.has(f) || had[f] !== HASHES[f]) continue
      const hit = await old.match(f, MATCH)
      if (!hit) continue
      await cache.put(f, hit)
      done.add(f)
    }
  }
  return done
}

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'skip-waiting') self.skipWaiting()
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((names) => Promise.all(names.filter((n) => n.startsWith(PREFIX) && n !== CACHE).map((n) => caches.delete(n))))
      .then(() => self.clients.claim()),
  )
})

self.addEventListener('fetch', (event) => {
  const req = event.request
  if (req.method !== 'GET') return
  // Only this game's own files; anything else (the visit counter) goes to the network untouched.
  if (!req.url.startsWith(self.registration.scope)) return
  if (req.headers.has('range')) return

  if (req.mode === 'navigate') {
    // Any page in the game is index.html (?nosw, ?tier= and the rest are read by the game).
    event.respondWith(
      caches
        .open(CACHE)
        .then((cache) => cache.match('index.html', MATCH))
        .then((hit) => hit || fetch(req)),
    )
    return
  }

  // The full-detail truck models aren't in the install list (a phone on the
  // Lite tier never needs them): keep each one the first time it's loaded.
  const keep = /\/models\/(truck|body)-[a-z0-9]+(-\d+)?\.glb\.gz$/.test(new URL(req.url).pathname)
  event.respondWith(
    caches.open(CACHE).then((cache) =>
      cache.match(req, MATCH).then(
        (hit) =>
          hit ||
          fetch(req).then((res) => {
            if (keep && res.ok) cache.put(req, res.clone()).catch(() => {})
            return res
          }),
      ),
    ),
  )
})
