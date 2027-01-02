# CLAUDE.md: Bump Stop

A Longlight Interactive game. A rally-raid truck builder: build the truck,
run it on the test track until the suspension gives up, read why, tune it,
then send it into a multi-day raid where damage stacks from stage to stage.

- **Plan of record:** `docs/BUMP-STOP-PLAN.md`. Work through its Staged PRs
  (0 to 13) in order. Don't start a later PR's features early.
- **Progress:** `docs/STATUS.md`. Add a line in every PR.
- **Names:** `docs/NAMES.md` and section 8 of `.github/LONGLIGHT-STUDIO.md`
  before inventing any name.
- This file wins over the plan and the studio catalogue where they disagree.

## Working with Kelbo

- Use the name Kelbo only. No real name, initials or email anywhere in the
  repo, a commit, a PR or a log.
- Kelbo is a beginner-plus coder who tests on his phone from the live site.
  End every task with a plain-language summary and how to test it on a phone.
- Canadian spelling in everything players and Kelbo read: colour, centre,
  metre, tire, defence, organize.
- Branch, PR, merge when the **deploy** check passes: squash merge on green
  is fine. Never push to `main`. Keep each PR small enough to read on a
  phone; split a plan PR into parts (1a, 1b…).
- The plan pitches; Kelbo decides. Ask when unsure about a real design question.
- Commits are authored as Kelbo's GitHub account: `git config user.name "Jxstrr0"`,
  `git config user.email "322161611+Jxstrr0@users.noreply.github.com"`.
- **Anything that costs money needs a quote and Kelbo's explicit yes first,
  every time.** Never retry a paid generation in a loop.

## Decisions (Kelbo, 25 November 2026)

- Name **Bump Stop**. Repo `Jxstrr0/BumpStop`.
- **Three classes from day one:** light 4x4, heavy truck and side-by-side
  (all in from plan PR 3).
- **An English-flavoured north** for the made-up country (not Finnish).
- Address **`https://bumpstop.longlight.games/`**, approved for the studio
  DNS file. Chosen in PR 0 and **never to move** (a new address strands
  players' saves).
- Settled since: a made-up northern country (Birchland) with summer and
  winter raids; the era 1985 to 2025; a hired driver while you call the
  pace; **six raids a year** (Kelbo, 26 November 2026). Every name the game
  shows is picked (`docs/NAMES.md`). **1.0** shipped on 26 November 2026.
- **Design and watch only**, no steering. **Nobody gets hurt:** trucks
  break and stop; crews are always fine.

## Stack (fixed; ask before changing)

- TypeScript (strict), Vite (`base: './'`), three.js from npm (0.187) in its
  own chunk. UI is plain DOM and CSS. No framework. Copied from Mainline.
- Vitest for the sim. ESLint plus `tsc`.
- Hosting: GitHub Pages from Actions.
- No backend, accounts, ads or API keys. Analytics: the cookieless
  Cloudflare Web Analytics beacon at the end of `index.html`, which counts
  visits and load speed like every Longlight game (Bump Stop's own Web
  Analytics site since 11 December 2026), and the anonymous play
  counts below (`src/analytics.ts`). Nothing else.
- The built page carries a Content-Security-Policy (1.43.5.0, adapted from
  Hull Down): `src/pwa/pagePolicy.ts` writes it into `dist/index.html` in the
  build, before the offline copy is hashed. The browser refuses anything not
  on it, so a new outside address, or a new kind of thing the page loads,
  must be added there in the same PR and played through at phone size.
  `npm run dev` has no policy; check such a change with `npm run build` and
  `npm run preview`.

## Folders

```
src/sim/      pure maths: ride model, ground, heat, wear, raids   (PR 1+)
src/data/     every tuning number and all player-facing text
src/render/   three.js scenes            (PR 5)
src/ui/       DOM screens, traces, the report
src/audio/    engine voice and hits      (PR 6)
src/persist/  saves, save code, safety   (PR 8)
src/analytics.ts  anonymous play counts   (1.48.0.0)
scripts/      bundle check, release title, harnesses
tests/        Vitest tests
docs/         the plan, NAMES.md, STATUS.md
```

## Rules for the sim

- `src/sim/` and `src/data/` import nothing from three.js, the DOM, `render`,
  `ui`, `audio` or `persist`. ESLint enforces it.
- No `Math.random`, `Date.now` or `performance.now` in the sim. Seeded RNG
  only (`src/sim/rng.ts`; `rng.fork('name')` for a named stream per system).
- No `Math.sin`, `Math.exp`, `Math.pow` and friends in the sim: use
  `src/sim/det.ts`. `tests/simPurity.test.ts` scans for all of these.
- Every tuning number lives in a table in `src/data/`, never inline.
- SI units inside the sim (kg, m, s, N, W, J, K); convert only for display.
- A fixed time step (the ride model runs at 500 Hz). Long stages run full
  detail on sample sections and scale heat and wear between them.
- Every failure gets a cause the player can read in a trace and a "where to
  fix it" jump. Fade comes out of the damper heat physics, never a dice roll.
- Player-facing text lives in `src/data/strings.ts`.

## Look ("Works livery"; Kelbo picked it, 22 December 2026, 1.55.0.0)

The paint of a 1980s rally team. Sand pages, white panels with three slanted
stripes along the top, slanted lettering, the name on a tilted white door
plate. Light first, with a warm dark mode that follows the phone. Every colour
is a CSS variable at the top of `src/style.css`; use those, never a new hex.

| Token | Light | Dark |
| --- | --- | --- |
| `--bg` | `#DCCDB0` (sand) | `#171512` |
| `--panel` / `--panel-2` | `#FFFDF8` / `#F3ECE0` | `#24211C` / `#312D26` |
| `--line` | `#CDBFA6` | `#494338` |
| `--ink` / `--muted` | `#1B1C1F` / `#57524A` | `#F4EDE0` / `#B8AE9D` |
| `--accent` (fill, dark text on it) | `#FF4FB2` | `#FF5CB8` |
| `--accent-text` | `#A30D64` | `#FF7CC6` |
| `--stripe-2` / `--stripe-3` (trim only) | `#FF8A1F` / `#FFC83D` | the same |
| `--pick` (what is picked) | `#1B1C1F` | `#F4EDE0` |
| `--cool` / `--warm` / `--hot` | `#1A5793` / `#7D4900` / `#A81C24` | `#7DBBF2` / `#F0AE45` / `#FF8080` |

- One magenta main button per screen (`.start-btn`, slanted). Picks are black.
  Corners are 3 to 4 px; no pills on game pieces, no glows.
- Player text is plain and short, without em-dashes.
- The app icon (`public/icon.svg`) and `public/og.jpg` are drawn by
  `scripts/pictures.mjs`; `public/start-truck.webp` is a frame of the game.
- **The trace rule, everywhere:** cool blue for normal, amber for warm, red
  for over the limit, always with a word too (the chips say Normal, Warm,
  Over the limit). Colour is never the only signal.
- Fonts, self-hosted from `@fontsource`: **Kanit** italic (headings, main
  buttons, truck stickers), **Overpass** (text) and **Overpass Mono** (numbers).
  No other Longlight game uses them, or magenta.
- Text colours pass 4.5:1 on the sand and the panels in both modes.
- Phone first, portrait first, one thumb. Works down to 360 px wide. Tap
  targets at least 44 px.

## Versions

- Four numbers, Major.Minor.Patch.Build, in the root `VERSION` file.
  `vite.config.ts` reads it and the build fails if it isn't four numbers.
- Shown in the footer as `v0.1.0.0 · <sha> · <date>`.
- Bump `VERSION` in the PR that makes the change, and add a line to `docs/STATUS.md`.
- Title each PR `PR <n>: <summary> — v<version>`: `publish-release.yml`
  makes a GitHub Release from it when `VERSION` changes on `main`, and the
  studio site reads that.
- `package.json` keeps its own three-part number; players never see it.

## Start screen (1.47.0.0, Kelbo, 8 December 2026)

One start screen layout in every Longlight game, each keeping its own look, opened on every launch:
`src/ui/startScreen.ts`, over the tabs. One big Continue (or Start on a fresh garage), this game's
extras (Shakedown, Build, Test, Raid), then the row every game shares, **Saves** (a dot from `safePlaces`, the
Settings Saves card's count), **Settings** and **Help**, in that order, and the studio foot. Keep new
start-screen buttons in the extras, never in the shared row.

## First run and feel (1.56.0.0, Kelbo, 22 December 2026)

Start on a fresh garage opens the coached run once (`src/ui/firstRun.ts`: the real test track on a
throwaway build, coached through `Coach` in `src/ui/shop.ts`); `bumpstop.firstRun` remembers it on this
phone only, never in a save, a code or the cloud copy. The stamp, jolt and flash for a break are
`src/ui/breakFeel.ts` and `src/ui/feel.css`, timings in `src/data/feel.ts`: looks and sound only, never
the sim. The service worker carries a big file over from the last version when its fingerprint matches,
so a changed sound needs no new name.

## Shakedown, the daily (1.62.0.0, Kelbo, 24 December 2026)

The day's badly set up truck and three runs to make it last: tuning only, farthest run counts, no leaderboard.
Rules and medals `src/sim/shakedown.ts` (pure: the screen hands in the phone's day as `YYYY-MM-DD`), numbers and the
ways a truck can be wrong `src/data/shakedown.ts`, screens `src/ui/shakedown.ts` (the real test track through `Coach`
in `src/ui/shop.ts`, on a throwaway build), log `src/persist/shakedown.ts` under `bumpstop.daily`: this phone only,
never in a save, a code or the cloud copy, always read through `tidyDaily`. The days are a checked list,
`src/data/shakedownDays.ts`: never edit it by hand. **A sim change that moves a distance fails
`tests/shakedown.test.ts`: make a fresh list** with `scripts/harness/shakedown.harness.ts`, then `shakedown-list.mjs`
(about 20 minutes). A fresh list changes the day for everyone. Its start is `game_started` with how "daily".

## Anonymous play counts (1.48.0.0, Kelbo, 11 December 2026)

`src/analytics.ts` (adapted from Prairie Engine Works `src/app/analytics.js`) sends short notes to
PostHog in its cookieless mode (nothing stored on the phone, no id, IP thrown away, no person
profiles; no SDK and no package: the file builds each POST to `https://us.i.posthog.com/i/v0/e/`
itself, a beacon when the page is put away): `$pageview`, `game_ready {load_s}` (`boot`,
`src/main.ts`), `game_started {how, first}` (leaving the start screen, `go` in
`src/ui/startScreen.ts`), `raid_finished {place, field, career}` (`finalScreen` in `src/ui/raid.ts`,
not when a saved raid reopens), `support_tapped {from}` and `$pageleave`, each with the version,
seconds played and the device facts. `raid_finished` and `$pageleave` also carry `smoothFacts()` (`src/render/tiers.ts`,
1.63.0.0): how the 3D ran in one word (`fps`: smooth, okay or slow against 60 a second, left out under five
seconds) and the graphics `tier`; never a frame count. `?fps=1` in the address shows the real number on screen. `clean` lets through numbers, true or false and short plain
words only: never send a save, a save, cloud or build code, a name or anything typed, and never add
an id. Sent only from `bumpstop.longlight.games`; off on itch.io (`onItch`), off on any other address
(local, previews) and when More › Settings › Help and about › **Play counts** is Off
(`bumpstop.analytics`, "off" only, this phone's own key: never in a save, a code or the cloud copy).
No screen recordings or autocapture. A new note or a new fact on one needs the studio's privacy page
(`privacy.html` in `Jxstrr0/Kelbo.Website`) kept true. The numbers live in PostHog, never in this repo.

## Storage (from plan PR 8)

- Longlight Supporter perks (1.45.0.0, Kelbo, 8 December 2026): `src/persist/supporter.ts`
  asks `https://account.longlight.games/api/me` (a yes or no, never an email) and keeps
  a yes in `bumpstop.supporter` on this phone (60 days while signed out; a signed-in
  "no" clears it). Supporters get the Longlight livery and colours, a Supporter
  sticker, other team colours (`bumpstop.highlighter`) and a badge. Looks only: never
  gate anything that is free. Neither key goes in a save, a code or the cloud copy.
- localStorage keys start `bumpstop.` (`bumpstop.cloud` is this phone's cloud
  backup switch and cloud code, 1.44.0.0: never in a save or a code; the copy
  goes to `https://saves.longlight.games/v1/bumpstop/`, Kelbo.Website
  `.github/worker/saves.js`); IndexedDB database `bumpstop` (three
  slots); cache names start `bumpstop-`; save code `BMP1:`; truck build codes
  `BMPT1:`; backup file `bump-stop-backup-YYYY-MM-DD.txt`. All checked free
  in studio section 5 on 25 November 2026.
- Never clear or delete anything outside those prefixes. No `localStorage.clear()`.
- Players' save codes are their personal data: decode them locally only.

## Branding

Bump Stop keeps its own look. The Longlight brand applies only to studio
pieces: the loading splash, the credit line, the studio link and the studio
block on a credits screen.

- Logo: the official files in `public/brand/`. Never redraw, recolour or
  replace the letters with live text.
- Studio colours: clay `#D97757`, purple `#7B3FC4`, slate `#141413`, ivory
  `#FAF9F5`, lilac `#B48CE8`. Studio font: Space Grotesk, self-hosted.
- Always "Longlight Interactive" in full. Credit line:
  `© 2026 Kelbo / Longlight Interactive`. Studio link: https://longlight.games/

## Content rules

- Fictional people, teams, sponsors, parts makers, raids and places. Real
  suspension terms used as they are (compression, rebound, bottoming,
  bypass, unsprung mass). No real raids, brands or places.
- Add every new name to `docs/NAMES.md` and propose it to Kelbo first.
- Copied code gets `// Adapted from <Repo> <path> (<date>)`. Never import
  across repos or hotlink. Never change another Longlight repo.
- CC0 and CC BY assets only; every third-party file gets a line in `CREDITS.md`.

## Commands

- `npm run dev`: Vite dev server
- `npm run lint`: ESLint and type check
- `npm run test`: Vitest
- `npm run build`: production build to `dist/`, then the first-load budget check (15 MiB)

The PR check is the `deploy` workflow: lint, test, build. Merging to `main`
publishes to Pages.

## Studio catalogue

`.github/LONGLIGHT-STUDIO.md` covers every Longlight game. Don't edit the
copy here; the master lives in `Jxstrr0/Kelbo.Website`.

## Reuse first, keep it lean

A preference, not a hard rule (Kelbo, 20 December 2026: fewer tokens spent and less code to look after).

- Before writing something new, look for what the repo already has: an existing helper, table or module, the language's standard library, or a built-in browser or platform feature.
- Add no new dependency, package, CDN script or outside service without a reason written in the PR.
- Make the smallest change that does the job. Don't refactor or tidy beyond the task.
- For bigger changes (a new feature, or edits across several files, not a one-liner), run `/simplify` on the diff before opening the PR.
