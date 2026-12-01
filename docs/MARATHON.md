# Marathon stages

Added in 1.37.0.0 (Kelbo picked it from the 29 November 2026 list of ideas).
Code: `isMarathonNight`, `bivouacHours`, `bivouacJobs` and `nightSpares` in
`src/sim/raid.ts`. Numbers: `MARATHON`, `JobSpec.who` and
`Raid.marathonAfter` in `src/data/raids.ts`.

## The idea

On a real rally raid a marathon stage is two days with no service in
between: the drivers reach a bivouac their crews can't get to, and fix
their own trucks with whatever they carried. In Bump Stop some raids now
have a night like that. It makes the recovery kit (and, until v1.42, the
spares kit) count for more: whatever breaks on a marathon stage, the truck
starts the next day on the driver's roadside fixes.

## Which raids

| Raid | Marathon night after stage | Stages |
| --- | --- | --- |
| Washboard 800 (`summerRaid`, free play too) | 3 | 5 |
| Polar Night Raid (`autumnRaid`) | 3 | 5 |
| Dust Supper (`nationalRaid`) | 4 | 7 |
| The Whole Damn Country (`longOne`) | 4 and 11 (one a week; the rest day is after 7) | 14 |
| Frozen Knuckle (`winterRaid`, free play too) | 3 | 4 |

The short raids (the sprints) have none. The entry card, the career's
next-raid card and the morning roadbook say so.

## A night with no crew

| | Crew night | Marathon night |
| --- | --- | --- |
| Hours | 8 (more with the garage's crew), 16 on the rest day | **4**, the driver's own (the garage's crew doesn't count) |
| Work speed | the crew's | **1.25 times slower** (one pair of hands, by headlamp), times the driver's fix time |
| Money for parts | the allowance, or the garage's money | **none**: everything is from the toolbox, so nothing costs anything |
| Spares | all that's left | only what **rides on the truck** (the parts truck's extras from the garage's late tools are with the crew) |
| Swept in late | 3 h less, never below 2 | 3 h less, never below **1** |

Every job now says who can do it (`JobSpec.who`):

- **Both** (the crew, or the driver alone): fit a new tire, patch a tire,
  fit a new shock, fit a new CV joint, reset the spring preload.
- **Crew only** (they need the crew's truck: a welder, a press, oil, parts
  to buy): rebuild a shock, weld a mount or the frame, fresh oil, new
  bushings, new springs, and the three jobs under the truck. These wait for
  the next night, so a leaking oil pan leaks on through the second day.
- **Driver only** (marathon nights; a crew would weld it properly):
  - **Bolt a plate over the cracked mount**: 1.5 h, leaves 60% of the
    damage (a weld leaves 30%).
  - **Clamp a plate along the frame**: 2.5 h, leaves 70% (a weld leaves 40%).

What helps:

- **The mechanic driver** (fix time 0.7): every job goes about a third
  quicker, so four hours go further.
- **A high-lift jack** in the recovery kit (`laddersJack`, `cableWinch`,
  `boardsJack`, `ropeWinch`): tire, shock and CV swaps take 0.85 of the
  time, as at the roadside.
- **The recovery kit** generally: a truck the sweep truck tows in reaches
  the marathon bivouac with only one hour to work on it.

Light 4x4 example, veteran driver, no jack: a new tire takes 0.63 h, a new
shock 1.9 h, a plate over a mount 1.9 h. Four hours is two or three jobs.

## Around it

- **The rivals** had no crew either: on the stage after a marathon night
  their chance of trouble is 1.3 times as high (`MARATHON.rivalRisk`), in a
  raid you drive and in the career's raids you skip.
- **The truck stays dirty**: nobody hoses it down, so most of the mud and
  dust is still on it in the morning (`GRIME.marathon`).
- The bivouac screen says what helped (mechanic, jack), what waits for the
  crew, and that there's nothing to buy. The roadbook's finish line reads
  "Finish · marathon bivouac, no crew"; the next morning says the crew is
  waiting that night. The glossary has **Marathon stage**.

## Saves

Nothing new is saved: a marathon night comes from the raid and the stage
number, so raids saved before 1.37 pick it up where they are. Tests:
`tests/marathon.test.ts`.
