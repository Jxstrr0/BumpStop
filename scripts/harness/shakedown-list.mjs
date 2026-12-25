/**
 * Writes `src/data/shakedownDays.ts` from what `shakedown.harness.ts` found:
 * the classes take turns, and no one fault turns up in more than its share.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs'

const DAYS = 120
/** The most days one fault can be on. */
const FAULT_SHARE = 30
const CLASSES = ['light4x4', 'heavy', 'sxs']

const read = (part) => readFileSync(`/tmp/shakedown-${part}.jsonl`, 'utf8').trim().split('\n').map((l) => JSON.parse(l))
/** Days already played (SD_KEEP), which stay where they are. */
const list = existsSync('/tmp/shakedown-keep.jsonl') ? read('keep') : []
const found = [0, 1, 2, 3]
  .flatMap(read)
  // The harness tries the same ideas every time, so a day already played can turn up again.
  .filter((d) => !list.some((k) => k.seed === d.seed))
  .sort((a, b) => a.n - b.n)
const waiting = Object.fromEntries(CLASSES.map((c) => [c, found.filter((d) => d.cls === c)]))
const used = {}
for (const f of list.flatMap((d) => d.faults)) used[f] = (used[f] ?? 0) + 1
let previous = list.at(-1)?.faults ?? []
while (list.length < DAYS) {
  // The class whose turn it is, or the next one with any left; not the last day's fault again if there's a choice.
  const turn = CLASSES.map((_, i) => CLASSES[(list.length + i) % 3])
  const fits = (d) => d.faults.every((f) => (used[f] ?? 0) < FAULT_SHARE)
  const cls = turn.find((c) => waiting[c].some(fits))
  if (!cls) throw new Error(`Only ${list.length} days: run the harness for more (SD_WANT).`)
  const day = waiting[cls].find((d) => fits(d) && !d.faults.some((f) => previous.includes(f))) ?? waiting[cls].find(fits)
  waiting[cls].splice(waiting[cls].indexOf(day), 1)
  for (const f of day.faults) used[f] = (used[f] ?? 0) + 1
  previous = day.faults
  list.push(day)
}

const row = ({ n: _n, sorted: _s, ...d }) => `  ${JSON.stringify(d).replace(/"(\w+)":/g, '$1: ').replace(/"/g, "'").replace(/,/g, ', ')},`
writeFileSync(new URL('../../src/data/shakedownDays.ts', import.meta.url), `/**
 * Shakedown's days, each one driven and checked (${list.length} of them). Made by
 * \`scripts/harness/shakedown.harness.ts\` and \`shakedown-list.mjs\`: don't edit
 * by hand. A change to the sim that moves a distance needs a fresh list.
 */
import type { ShakedownDay } from './shakedown'

export const SHAKEDOWN_DAYS: readonly ShakedownDay[] = [
${list.map(row).join('\n')}
]
`)
console.log(list.length, used, Object.fromEntries(CLASSES.map((c) => [c, list.filter((d) => d.cls === c).length])))
