/**
 * Marathon stages (after 1.36): what a night with no crew costs. Drives the
 * free-play raids that have one, on Steady with the bot's bivouac jobs, for
 * each class with the stock spares kit and with a full kit and a jack, and
 * prints the raid time, the stops and the place in class, with the marathon
 * and without it.
 *
 *   npx vitest run --config vitest.harness.config.ts marathon
 *
 * X_CLS and X_RAIDS pick a subset (comma lists). X_CODE=1 also prints a
 * save code parked the night before the first marathon stage and one at its bivouac (Washboard 800, light
 * 4x4), for screenshots: paste it into More → Saves → Load a save code.
 */
import { it } from 'vitest'
import { stockBuild } from '../../src/sim/build'
import { driveAutoStage } from '../../src/sim/career'
import { RAIDS, type RaidId } from '../../src/data/raids'
import type { ClassId } from '../../src/data/classes'
import { enterRaid, standings, type RaidState } from '../../src/sim/raid'
import { encodeSaveCode } from '../../src/persist/code'
import { newSave } from '../../src/persist/save'

const list = <T extends string>(v: string | undefined, all: readonly T[]) => (v ? (v.split(',') as T[]) : all)

function drive(raid: RaidId, cls: ClassId, kit: 'stock' | 'full'): RaidState {
  const b = stockBuild(cls)
  if (kit === 'full') {
    b.parts.spares = 'fullKit'
    b.parts.recovery = 'laddersJack'
  }
  const state = enterRaid(raid, b, 'veteran')
  while (!driveAutoStage(state)) { /* stage by stage */ }
  return state
}

function line(s: RaidState): string {
  const stops = s.results.reduce((n, r) => n + r.stops.length, 0)
  const late = s.results.filter((r) => r.late).length
  const table = standings(s)
  const pos = table.findIndex((x) => x.who === 'you') + 1
  const time = table[pos - 1]!.time
  return `${(time / 3600).toFixed(2)} h, ${stops} stops, ${late} late, ${pos}/${table.length}`
}

it('marathon stages', async () => {
  const classes = list<ClassId>(process.env.X_CLS, ['light4x4', 'heavy', 'sxs'])
  const raids = list<RaidId>(process.env.X_RAIDS, ['summerRaid', 'winterRaid'])
  for (const raid of raids) for (const cls of classes) for (const kit of ['stock', 'full'] as const) {
    const keep = RAIDS[raid].marathonAfter
    const on = line(drive(raid, cls, kit))
    ;(RAIDS[raid] as { marathonAfter?: readonly number[] }).marathonAfter = undefined
    const off = line(drive(raid, cls, kit))
    ;(RAIDS[raid] as { marathonAfter?: readonly number[] }).marathonAfter = keep
    console.log(`${raid} ${cls} ${kit}: marathon ${on} | no marathon ${off}`)
  }
  if (process.env.X_CODE) {
    const b = stockBuild('light4x4')
    b.parts.spares = 'lightKit'
    const state = enterRaid('summerRaid', b, 'mechanic')
    const n = RAIDS.summerRaid.marathonAfter![0]!
    // The bivouac the night before (the next morning is the marathon stage), then the marathon bivouac.
    for (const stop of [n - 1, n]) {
      while (state.stage < stop) driveAutoStage(state, 'push')
      const save = newSave()
      save.raid = structuredClone(state)
      console.log(`phase ${state.phase} stage ${state.stage}`)
      console.log(await encodeSaveCode(save))
    }
  }
})
