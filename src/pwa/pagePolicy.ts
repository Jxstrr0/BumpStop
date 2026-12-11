/**
 * The page's Content-Security-Policy, written into dist/index.html by the
 * build (`bumpStopServiceWorker` in vite.config.ts, before it hashes the
 * files for the offline copy). The policy is a list the browser enforces:
 * which files the page may run and where it may send anything. A script
 * slipped in from anywhere else (a tampered package, markup from a save) is
 * refused, and so is sending a save to an outside address.
 *
 * It changes nothing about how the game is built: no new tool, no package.
 * Any inline script in the built page is allowed by its fingerprint, worked
 * out here from the page as built, so editing one needs no change here.
 * `npm run dev` has no policy; only builds do. A new outside address, or a
 * new kind of thing the page loads, must be added here in the same PR.
 *
 * Pure: plain string work, shared by the build and the tests.
 *
 * Adapted from Hull Down scripts/page-policy.mjs (2 December 2026).
 */
import { createHash } from 'node:crypto'

/** Cloudflare Web Analytics, the one outside address the game uses (CLAUDE.md, Stack). */
const COUNTER_SCRIPT = 'https://static.cloudflareinsights.com'
const COUNTER_REPORT = 'https://cloudflareinsights.com'
/** Cloud backup (src/persist/cloud.ts), off until the player switches it on: Longlight's shared cloud
 *  saves Worker, which keeps a copy of the garages' save codes (Kelbo.Website .github/worker/saves.js). */
const CLOUD = 'https://saves.longlight.games/v1/bumpstop/'
/** The Longlight Supporter check (src/persist/supporter.ts): the account service answers yes or no, nothing else. */
const SUPPORTER = 'https://account.longlight.games/api/me'
/** Anonymous play counts (src/analytics.ts): PostHog's cookieless note intake, only from the live address. */
const PLAY_COUNTS = 'https://us.i.posthog.com'

/** The sha256 fingerprint of each inline script in the page, in the form the policy wants. */
export function inlineScriptHashes(html: string): string[] {
  const hashes: string[] = []
  for (const match of html.matchAll(/<script(\s[^>]*)?>([\s\S]*?)<\/script>/g)) {
    const attrs = match[1] ?? ''
    if (/\ssrc\s*=/.test(attrs)) continue
    hashes.push(`'sha256-${createHash('sha256').update(match[2] ?? '').digest('base64')}'`)
  }
  return hashes
}

/** The policy for a built page. Everything is the game's own files unless a line says otherwise. */
export function pagePolicy(html: string): string {
  return [
    "default-src 'self'",
    // The game's own scripts, any inline script by fingerprint, and the visit counter. No eval.
    ['script-src', "'self'", ...inlineScriptHashes(html), COUNTER_SCRIPT].join(' '),
    // Screens set sizes and colours with style attributes, and the splash has an inline style block.
    "style-src 'self' 'unsafe-inline'",
    // Photos, truck cards and share pictures are made in the browser (blob:), the 3D kit's textures too (data:).
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    "media-src 'self' blob:",
    // The game fetches only its own files, cloud backup its copy from the saves Worker, the Supporter check its yes or no,
    // and play counts post their anonymous notes; blob: and data: are the 3D kit reading its own textures.
    `connect-src 'self' blob: data: ${COUNTER_REPORT} ${CLOUD} ${SUPPORTER} ${PLAY_COUNTS}`,
    "worker-src 'self'",
    "manifest-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'none'",
  ].join('; ')
}

/** The page with the policy as the first thing after the charset line, before any script. */
export function withPolicy(html: string): string {
  if (html.includes('http-equiv="Content-Security-Policy"')) throw new Error('The page already has a policy.')
  const charset = /<meta charset="[^"]*"\s*\/?>/i
  if (!charset.test(html)) throw new Error('No charset line to put the policy after.')
  const policy = pagePolicy(html).replace(/&/g, '&amp;').replace(/"/g, '&quot;')
  return html.replace(charset, (line) => `${line}\n    <meta http-equiv="Content-Security-Policy" content="${policy}" />`)
}
