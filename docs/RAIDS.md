# Raids

How a raid works (plan PR 7). The sim is in `src/sim/raid.ts` (stages,
pace calls, roadside fixes, the bivouac), `src/sim/rivals.ts` (the other
entries) and `src/sim/highlight.ts` (clips for the 3D); long stages run
through `src/sim/stage.ts`. Every number is in `src/data/raids.ts`.

Part 7a is the sim and its tests. Part 7b adds the screens
(`src/ui/raid.ts`, with the 3D highlight in `src/ui/raidView.ts`).

## The screens

The Raids panel sits on the Raid tab and moves through the raid:

1. **Entry:** pick the raid and the driver. The truck is the one on the
   build screen and must pass the build rules; it says what spares are on
   board (and warns if there are none).
2. **Morning:** "Day 1 of 3", the stage's length, air temperature and par
   time; the roadbook (each piece of ground with its kilometre, and the two
   checkpoints); the truck's worn parts and spares; the pace call.
3. **The stage, a leg at a time.** The sim drives the leg (about a second on
   a phone), then its highlight plays: up to seven clips (every break, the
   rest spread along the leg), about half a minute. Clips play in 3D at
   true speed; a break plays in slow motion, closing in on the corner. Under
   the 3D: the leg, kilometre, ground and pace, a progress bar, and the live
   trace of the hottest oil or the most worn part filling in along the
   stage, with the stops listed as the highlight reaches them. "Skip"
   jumps to the checkpoint.
4. **Checkpoint card:** the clock, the place in class at this checkpoint, what
   cost time on this leg (stops, radio answers, leaks, fuel),
   the hottest oil and the most worn part, and the pace call for the next leg.
5. **Results:** the stage time, each stop, the day's table and the overall
   table (rivals' trouble noted under their names).
6. **Bivouac:** the hours bar, the spares left, and a button for each job.
   One job per part; jobs that don't fit the hours or spares grey out and say
   why.
7. **Final results** after the last stage, then enter another raid.

"Retire from the raid" (tap twice) goes back to the entry. The raid is saved
each morning, after each stage and at the end (plan PR 8, `docs/SAVES.md`);
a reload in the middle of a stage drives it again from its morning.

## A raid day

1. **Morning.** The roadbook for the stage: its length, ground and air
   temperature. The settings can change (spring rate, clicks, pressures...);
   the parts are locked once the raid starts (`raidTruck`).
2. **The stage**, in three legs split by two checkpoints (a third and two
   thirds of the way, to the nearest kilometre). Each leg has its own pace
   call: **Conserve**, **Steady** or **Push**.
3. **Breakdowns stop the truck.** The crew fixes it at the roadside, then
   the driver eases off one pace call for the rest of the leg. On rough
   ground rocks can get past the guards and dent the oil pan, diff or fuel
   tank, which stops the truck the same way and leaks until it's fixed:
   `docs/UNDERSIDE.md`.
4. **The bivouac.** Eight mechanic hours, the spares left on the truck and
   the money for parts. Pick jobs; what's left worn carries into tomorrow.
   Shock oil, springs and bushings also tire over the raid and make the
   next day's truck worse: `docs/BIVOUAC.md`.
5. **Results.** Stage time and the class standings against the rivals.

## How a stage is driven

Every piece of ground has a **Steady speed** for each class: about as fast
as the stock truck can go there all day. The pace call scales it
(Conserve 0.88, Steady 1, Push 1.12), and so does the driver. The ride sim
then drives the stage at those speeds, piece of ground by piece, from the
oil temperatures and the wear the truck already has (`runStage` with
`StageOptions.wear`). So heat, fade and wear all come out of the physics.

The stage clock is distance ÷ speed for each piece, plus the stops. A
driver's good ground saves a little time (better lines) without going any
faster, so it doesn't hit any harder.

### The Steady speeds (km/h)

| Ground | Light 4x4 | Heavy truck | Side-by-side |
| --- | --- | --- | --- |
| Graded road | 85 | 75 | 78 |
| Washboard | 68 | 62 | 64 |
| Rough gravel | 44 | 42 | 34 |
| Whoops | 27 | 25 | 24 |
| Rock garden | 30 | 48 | 26 |
| Jumps | 48 | 44 | 35 |

Winter ground (frost heaves, ice road, packed snow) has its own speeds, set
by grip: see `docs/WINTER.md`.

They came from a sweep: each stock truck on 10 km of each ground, 20 to
80 km/h, 20 °C. What it showed:

- **Rough gravel has a cliff.** The light 4x4's oil settles at 100 °C at
  40 km/h, 113 °C at 45, and fades at 50. Steady sits just under the cliff,
  so a long rough stretch at Push on a hot day is where dampers cook.
- **Washboard is the other way round.** Between 25 and 50 km/h the wheels
  hop on every ripple and the dampers fade within a few kilometres; above
  55 km/h the truck skims it and the oil stays cool. Drivers skim it fast.
- **Rocks cut tires** (light 4x4 and side-by-side) once you go much over
  30 km/h; the heavy truck's big tires don't mind.
- **Jumps wear axles and bump stops** as the speed goes up.

### Ride feel: good suspension is faster (v1.54)

Until 1.54 the suspension only decided whether the truck broke; every truck
of a class drove at the same speed. Now the Steady speeds above are the
**stock** truck's, and the driver goes faster in a truck that rides better
and backs off in one that rides worse (`src/sim/rideFeel.ts`, numbers in
`src/data/rideFeel.ts`).

For each ground, the ride sim drives a 200 to 500 m piece at the class's
Steady speed and measures how hard the body is shaken and how far the
tires' push on the road drops as they skip. Both are compared with the
stock truck on the same road; the speed follows the middle of the two
ratios to the power minus 0.5, between 0.82 and 1.12. The stock truck is
exactly 1. Lake ice is left out (only grip counts there). A better ride
holds a winter corner better by just as much, so good shocks can't cause a
slide.

- **Different ground wants a different truck.** Soft springs pay on graded
  road and washboard and cost on rocks and frost heaves; more rebound pays
  on rough gravel, whoops and jumps.
- **The worn truck is the one that's felt out**, so tired oil and sagged
  springs slow you down until the bivouac puts them right.
- **Faster is still harder on the truck.** Softest-everything is quick on
  paper and rides low, so rocks find the sump. In tests, three starts each:
  a 2005 light 4x4 with sensible rebound and softer springs finished the
  Washboard 800 in 10.9 h against 11.3 h untuned and 11.9 h with rebound
  wound off, and gained a place each time. Rivals are unchanged: with the
  best parts of the year and no tuning you finish about where you did.

The pace check says it for each ground: "Rough gravel: 47 km/h, 8% faster
than a stock truck."

### Engine and drivers

- **Engine:** on fast ground (graded and washboard) the speed follows the
  truck's power-to-weight against the stock truck's, to the power 0.15,
  between 0.94 and 1.08. A bigger engine is quicker on the open road; a
  heavier truck is slower.
- **Drivers** (named by their trade until Kelbo picks names):

| Driver | Speed | On the kit | Good on | Roadside fixes |
| --- | --- | --- | --- | --- |
| The veteran | 0.97 | smooth (6% slower on harsh ground) | rocks (10% less time) | normal |
| The charger | 1.03 | hard (6% faster on harsh ground) | whoops and jumps (7% less time) | normal |
| The gravel ace | 1.01 | neither | graded, washboard and rough (2% less time) | normal |
| The mechanic | 0.99 | fairly smooth | nothing special | 30% quicker |

Harsh ground is rough gravel, whoops, rocks, jumps and frost heaves. In
winter the veteran is good on ice roads too, and the gravel ace on packed
snow. Driver fees and
drivers wanting better trucks arrive with the career and money (plan PR 9).

## Roadside fixes

When something breaks, the truck stops where it broke:

| What broke | With a spare | Without (a bodge) |
| --- | --- | --- |
| Cut tire | 10 min, new tire (was 0.4 h; Kelbo, 28 Nov 2026) | 1.2 h, plugged: left 60% worn |
| Bottomed out (shock) | 0.9 h, new shock | 1.5 h: left 70% worn |
| Snapped axle | 1 h, new CV joint | 2 h: left 80% worn |
| Cracked mount | none | 1.2 h, strapped: left 60% worn |
| Cracked frame | none | 1.5 h, strapped: left 70% worn |
| Damper fade | none | wait for the oil to cool to its warm line |

Hours are times 1.5 on a heavy truck and 0.8 on a side-by-side. A bodged
part goes again sooner. A faded damper waits as long as the cooling
physics says (the oil heads for the air temperature, a fixed share closer
every second, from `coolStill` and the oil's heat capacity), and never less
than 10 minutes. The oil cools during every stop.

After four stops on one leg the crew limps to the checkpoint at a third of
the Steady speed, with nothing more breaking. A stage closes at twice its
par time (Steady, average driver, no stops); a truck still out is towed in
and gets the closing time plus two hours.

## Decisions on the radio (1.59)

Between the checkpoints the co-driver sometimes asks what to do (Kelbo picked it, 22 December 2026).
The road waits for the answer. The rules are in `src/sim/radioCalls.ts`, the numbers in
`src/data/radioCalls.ts` and the card in `src/ui/radioAsk.ts`. It's words only: no voice was recorded.

| He asks | When | You can say |
| --- | --- | --- |
| **A shock is cooked** | It has just faded, with 3 km or more of the piece left | Stop and let it cool (what the crew does by itself), or nurse it: crawl for 3 minutes, ease off for this piece, and cook 15% of the oil's life. It may fade again |
| **A part is worn** | 65% or more, with a spare on board and 3 km or more of rough ground next | Change it now, in 60% of the time it takes after a break; ease off; or hold the pace |
| **Rough ground ahead** | Sending it would put something at stake: shocks past Normal, 5% wear, or a 10% chance of a rock underneath or getting stuck. Then 6 times in 10 | Ease off, hold the pace, or send it, for this piece only |

- At most one question a leg and two a stage, never about the first piece of a leg (the checkpoint just
  asked). It comes to about one a stage.
- Each answer shows its time and what the ground does to the truck at that pace: the pace check's
  figures over that piece (`pieceCheck`).
- Only the raid screen asks (`StageRun.asks`). A contract truck, a simulated rival class and the balance
  bot drive as they always did, and "hold the pace" and "stop" give exactly that same stage.
- Checked by driving every answer to the same question to the end of the stage (66 questions over four
  raids): on rough ground sending it was usually a minute or so quicker, but it left the worst part up to
  70 points more worn, and now and then easing off saved a long stop or a lost stage.

## The bivouac

Eight mechanic hours a night (more with the career's crew), and twice that on the
finale's rest day at halfway (plan PR 13). Every part 5% worn or more gets jobs:

| Job | Hours | Uses | Wear left |
| --- | --- | --- | --- |
| Fit a new tire | 0.5 | a tire | none |
| Patch the tire | 0.75 | | half |
| Fit a new shock | 1.5 | a shock | none |
| Rebuild the shock | 1.25 | | half |
| Fit a new CV joint | 1.5 | a CV | none |
| Weld and plate the mount | 2 | | 30% |
| Weld and gusset the frame | 3 | | 40% |

Hours are times 1.5 on a heavy truck and 0.8 on a side-by-side. One job
per part per night. Every truck carries the same spares: a tire, a shock
and a CV joint (`SPARES_CARRIED` in `src/data/parts.ts`, since v1.42; before
that a build slot chose none, one of each or two of each), plus any the
parts truck brings. They are used up through the raid, at the roadside and
at the bivouac, and restocked at the garage's cost after it.

**What a night costs (1.61).** On the first nights of a raid the crew could do
everything, so there was nothing to choose. Now the driver sleeps beside the
truck, and every hour of work is an hour less sleep (fresh idea 6, picked by
Kelbo on 22 December 2026; `src/sim/nights.ts`, numbers in `src/data/nights.ts`):

- Three quarters of the hours worked is an ordinary day tomorrow. No work at
  all is a stage about 4% quicker, every hour used is about 1% slower. On a
  light 4x4 that's about a minute for each hour of work.
- The crew can work late, up to a quarter more hours, but each of those costs
  four times the sleep.
- It only changes the driving time, never the hits or the wear. A bigger crew
  does the same jobs in less of the night, so the garage upgrades help here too.
- The crew goes over tomorrow's roads (`dryRuns`): tomorrow's stage, four times
  at Steady, on other seeds than the real one, with the truck as it stands. A
  worn part that gave trouble in one of them is marked as a small chance, in two
  or more as a good one. In test raids about half of the second kind did, and
  about 1 in 50 of the parts it said nothing about. Wear on its own was a poor
  guide, because breaks come in bursts: one bad landing, one sharp rock.
- In test raids (three classes, four raids), fixing only what was worn 20 to
  35% or more beat fixing everything on the light 4x4 and the side-by-side, and
  fixing nothing lost hours. The heavy truck wears so slowly that on a short
  raid it does best with early nights.
- The bots and privateers never work late. Rivals don't sleep or tire.

Some nights are **marathon nights** with no crew at all (since 1.37): the
driver works alone for four hours with only what's on board. See
`docs/MARATHON.md`.

## Rivals

Each class has three or four rival entries (team names are still proposed;
privateers go by their number). They aren't driven by the ride sim, which
would take too long on a phone for a whole field: each is a seeded
estimate. A clean run takes their pace times the stage's par time,
wandering a little either way; then a roll for trouble, likelier on long
and harsh stages and for teams that push, costs them a random slice of
time on one leg. They're towed in after closing time like anyone. The same
raid always gives the same rival results. The career (plan PR 9) gives them
real trucks and habits that change.

## Rivals on the road (v1.39)

Kelbo picked it on 29 November 2026. You now see the other trucks on a
stage: catch one and you see it in front, in its dust, pulling over to let
you by; rub doors and you see it; pass one stopped with trouble and it's at
the roadside with its flat tire or smoking shock; a quicker one comes up
behind and goes past.

**Where you meet them** (`src/sim/encounters.ts`, numbers in `ENCOUNTER` in
`src/data/rivalShow.ts`). Trucks start a stage two minutes apart
(`GRUDGE.startGap`) in the order of the standings (`startOrder` in
`src/sim/grudges.ts`; on the first stage you start last, as the newest
entry). A rival isn't ride-simmed: on the road it drives each leg at an
even speed to hit its checkpoint times, and its trouble is one stop at a
seeded place on that leg (between 15% and 85% along). Your own truck's
place at each moment comes from the sim: `StageRun.clock` marks how far
you'd got at each step. Comparing the two every 5 s, and finding each
crossing to the second, gives the meetings:

- **pass:** you caught a truck that started ahead and went by.
- **rub:** the same, but it ended in a door rub (the same chances as
  before: a quarter on Steady, half on Push, a tenth on Conserve).
- **stopped:** you went by a truck stopped with its trouble. One that took
  a wrong turn is off on another road, so you never see it.
- **passedBy:** a truck that started behind caught you (only while you're
  driving, not while you're stopped at the roadside).

Each rival counts once for each kind on a stage, and two trucks swapping
back within two minutes are just running together. It's all seeded: the
same raid always gives the same meetings. Six career raids at Push gave
about 45 meetings.

**Door rubs are kept with the stage** (`StageRecord.rubs`), so the grudges
(`docs/CAREER.md`) go by the rubs you actually saw. Stages saved before
1.39 have no `rubs` and keep the old rule.

**What you see.** The highlight clip nearest each meeting is always one of
the leg's clips (`legHighlights` takes the meetings as must-haves, after
any breaks), and the meeting plays in it. A clip is only five seconds, so
the show is squeezed to fit (`rivalPlace` in `src/render/rivalPlace.ts`,
numbers in `RIVAL_SHOW`): the truck you catch starts 30 m ahead, a little
off your line so its dust is in your face, pulls over to the right and
lifts off; a rub only moves over far enough to touch, with a jolt and a
roll as the doors meet. The rival always keeps to the right, away from the
camera's side (the scenery rule), and rides the road the way your truck
rode the same stretch. It's the lighter model in its livery (team colours,
number and name, or a privateer's own paint: `rivalPaint` in
`src/sim/livery.ts`), on the class's stock parts, throwing its own dust.
The camera picks a chase shot (a front shot for a truck coming past).

**What you hear and read.** The caption says who ("Catching Privateer
#47.", "Door rub with Dee Rask!"), the co-driver calls "Truck ahead. On the
horn.", "Truck behind. Let them through." or "Truck stopped, right side."
as the clip starts, and "Ooh, doors! They won't forget that." or "We're
through. Nice." as you come level. The stage log gets a line for each
meeting as the stage passes its spot ("km 23.5: rubbed doors with
Privateer #31 going by."), even ones whose clip you skipped. Nothing in the
show changes a result.

## The free-play raids

Names picked by Kelbo on 26 November 2026 (`docs/NAMES.md`); the ids in the
code are the old working names in brackets.

| Raid | Stages | Length |
| --- | --- | --- |
| Blackfly Classic (`summerSprint`) | 3: logging roads, rock country, the old burn | about 100 km a day |
| Washboard 800 (`summerRaid`) | 5: logging roads, eskers, rock country, hot haul roads, the old burn | 160 to 190 km a day |
| Cold Start 300 (`winterSprint`) | 3: ice roads, frost heaves, the big lake | about 90 km a day |
| Frozen Knuckle (`winterRaid`) | 4: ice roads, frost heaves, the big lake, the tundra | 140 to 170 km a day |

The winter raids (plan PR 10b) bring cold oil, studs, corners you can slide
off and lake ice that can crack under a heavy truck: `docs/WINTER.md`.
Every entry drives the same roads (each raid has a fixed seed), so a second
go shows what a change did.

## Weather that changes mid-stage

Kelbo picked this on 26 November 2026. Numbers: `src/data/weather.ts`; the
roll: `src/sim/weather.ts`; driving it: `advanceStage` in `src/sim/raid.ts`.

- **The forecast.** About 45% of mornings carry one: a **thaw** (summer
  stages at 20 °C or cooler), a **dust storm** (summer stages at 19 °C or
  warmer) or a **whiteout** (winter). It says how likely it is (possible
  30%, likely 60%, expected 85%) and a window 20% of the stage long
  where it may come in; the real place is inside it, somewhere from a
  quarter to four fifths of the way. The roadbook shows the window as a
  pencil note, and the morning screen says what that weather does.
- **The roll** is seeded on the raid's seed and the stage, so the same raid
  always has the same weather (in free play every go; in the career each
  year's running has its own).
- **Once it turns**, to the finish, the ground it changes is built
  differently by the ride sim (`GroundMod` in `buildProfile`: bigger or
  longer base roughness, taller features, less grip; the same bumps, so
  nothing else moves), the driver slows down on it, and the air changes:

| | Thaw | Whiteout | Dust storm |
| --- | --- | --- | --- |
| Ground | gravel and dirt (not rock) | everything | all summer ground |
| Roughness / ripple length | ×2.2 / ×2.5 (long soft ruts) | ×1.3 / ×1 | ×1 / ×1 (the road is the same) |
| Features (washboard, whoops, rocks, jumps, heaves) | ×1 | ×1.2 (drifts) | ×1 |
| Unseen ruts (hit at speed, like at night outside the lamps) | | | 80% of them (`unseen`) |
| Grip | ×0.7 | ×1 | ×1 |
| Speed | light 0.85, heavy 0.8, side-by-side 0.88 | 0.75 | 0.8 |
| Air | −4 °C | −6 °C | +5 °C |
| Tightest corner on winter ground | | ×0.72: Push slides, studs or not | |

- **What it does**, from the forced-weather runs while tuning: a thaw costs
  time but runs the oil cool (the long ruts work the springs, not the
  dampers), so Push can be the right call; a dust storm hides the road
  (since v1.35, Kelbo, 28 November 2026: it used to make the bumps
  bigger, which real dust can't do): the driver can't see ruts and holes
  coming and hits most of them at speed, as at night past the lamps, so
  cut tires and bent parts come from the hits while the oil runs no
  hotter, a day for Conserve or tougher tires; a whiteout costs a quarter of the
  speed and Push slides into the snowbank once a piece of winter ground.
- **The piece of ground it turns on** is driven up to the turn, then the rest
  on its own seed (`:w`), so the trace has a point right at the turn.
- **Everyone slows.** The legs' par (and so the closing time and the rivals'
  pace) takes the slow-down past the turn; the rivals' trouble chance goes
  up by `rivalRisk` times the share of the stage it covers.
- **On screen:** the forecast in the morning and in the roadbook, a line in
  the stage log as the highlight passes the turn, the weather at each
  checkpoint (on since km n, an updated forecast, or held off), a line in the
  day's results, and in the 3D highlight the fog closes in and changes
  colour (`WEATHER_LOOK`), with the weather named under it.
- **Updated forecast** (Kelbo's playtest): at a checkpoint before the
  weather comes, the chance moves part of the way towards what will really
  happen (`forecastAt` in `src/sim/weather.ts`, shares in
  `WEATHER_ROLL.update`), further once the truck is inside the window, which
  then starts from where the truck is. Honest, never certain.
- **Saves:** each stage result keeps the day's weather (`StageRecord.weather`);
  saves from before have none and load as they are.

## Night stages (v1.24)

Some winter stages run into the dark, and the Polar Night Raid gets darker
every day. The stage splits where it gets dark; after that the driver only
goes as fast as the lamps let them stop, and ruts outside the beam are hit
blind. All of it: `docs/NIGHT.md`.

## The pace check and what Push costs

Playtest, 26 November 2026: "Push is always right, and the rigs don't
predict the raids." Two changes:

- **The pace check** (`src/sim/paceCheck.ts`, numbers in
  `src/data/paceCheck.ts`, on screen `src/ui/paceCheck.ts`). Each morning,
  above the pace call, the ride sim drives 5 km of each kind of rough
  ground on the day's stage (graded gravel and lake ice are left out) at
  Conserve, Steady and Push, with the truck as it stands that morning (its
  tired oil, sagged springs and cracked bushings included), the hired
  driver and the stage's air. One line per pace call: the hottest the
  shocks get and where, and the worst part's wear per 10 km and where, each
  with its word (Normal, Warm, Over the limit) and the line in the worse
  one's colour. It's the stage's own physics (`runStage`, sampled) on its
  own seeded road, worked out a ground per frame so the screen doesn't
  freeze. It can't know the weather or how warm the oil starts, so it
  says it's a guide.
- **Push ages the truck.** Harsh kilometres (rough, whoops, rocks, jumps,
  frost heaves) wear the springs and bushings 1.7 times as fast at Push,
  0.6 times at Conserve (`CONDITION.paceLoad`); the oil's heat and the
  bottom-outs already followed the speed. So Push gains time today and
  leaves more for the crew to put right tonight, and over a long raid it
  adds up (`docs/BIVOUAC.md`).

What the sim says about Push (light 4x4, the veteran, four seeds,
`scripts/harness/push.harness.ts`): on the Washboard 800 Push was no
quicker than Steady for a stock truck or one with 1986's best dampers and
tires (its extra cut tires and fades ate the gain), and cost a fifth to a
third more in repairs; on Dust Supper the better truck was about 10%
quicker on Push for about 30% more repairs; on the Cold Start 300 Push on
plain tires was slower (it slid into the snowbanks). So Push pays when the
truck is built for it, and the pace check is how to tell.

## Highlights for the 3D

A long stage drives a full-detail sample of each 5 km chunk and works out
the rest. Each sample is the real sim, so the highlight is made of them: a
pose log runs while each sample is driven, then the busiest five seconds
(where the wheels worked hardest) are cut out, with just the road under
them, plus room for the camera. If something broke in the sample, the clip
is the last 3.5 seconds before the break. Recording never changes a result;
a test checks it.

Since the radio co-driver (v1.23.0.0) a clip starts up to two seconds
before its busiest stretch (`CLIP.lead`), still five seconds long, so the
truck is seen coming up to the jump and the co-driver has time to call it
(`docs/SOUND.md`, "The radio co-driver").

Since rivals on the road (v1.39) the clip nearest each meeting with a
rival is always kept, after any breaks, so you see it ("Rivals on the
road" above).

## The raid balance bot

`tests/raidBalance.test.ts` drives the Blackfly Classic (`summerSprint`) with each class's
stock truck, a light spares kit and the gravel ace, at each pace call, and
checks:

- Steady gets home: never towed in, no fade, at most one stop.
- Conserve is slower, runs cooler and stops no more often than Steady, and
  wears the truck less than Push. (Slower isn't always kinder on every
  part: a slower jump landing can hit an axle harder.)
- Push is quicker on a clean stage, runs hotter, and has more stops or
  more wear than Steady.

What the stock trucks did when the speeds were set (gravel ace, light
kit, the most the bivouac could fix each night):

| Blackfly Classic | Conserve | Steady | Push |
| --- | --- | --- | --- |
| Light 4x4 | 5.1 h, 2nd | 4.4 h, 2nd | 5.6 h, 4th (two cut tires on day 2) |
| Heavy truck | 5.4 h, 3rd | 4.8 h, 2nd | 4.2 h, 1st |
| Side-by-side | 5.8 h, 5th | 5.1 h, 3rd | 5.9 h, 5th (two cut tires on day 2) |

## Career raids (plan PR 9)

The career (`docs/CAREER.md`) adds three raids to the data: Dust Supper
(7 stages), the Polar Night Raid (5) and the finale, the Whole Damn Country
(14). Its six-raid year also runs the two winter raids and the Washboard 800.
The Gravel Pit Derby (`midsummerSprint`, 3 stages) stays in the data but
left the calendar when the year went from eight raids to six. The free-play panel offers the two summer raids and the two winter
raids (`FREE_RAID_IDS`). A career raid's entry also carries four things a
free-play raid leaves out: `seed` (this year's roads, so the same raid is a
new road each year), `route` (from the second season on), `field` (the rival teams with the trucks they have
that year, from `src/sim/teams.ts`) and `hours` (the garage's mechanic
hours at each bivouac, more with a bigger crew).

## Routes that change each year (1.60)

Until 1.60 a raid had the same stages in the same order every year; only the
road seed changed, so one good truck answered the same raid for 40 years
(fresh idea 5, picked by Kelbo on 22 December 2026).

- **The first season drives the roadbook** as written in `RAIDS`, and so do
  free-play raids. Every year after gets a new route (`src/sim/routes.ts`).
- **What moves:** the stages come in a new order, about a quarter of them (at
  least one) are swapped for another kind from the same season, and the whole
  raid gets 1.6 times as much of one rough ground and 0.6 times as much of
  another. Graded road or packed snow makes up the difference, so days stay
  about as long. The numbers are in `src/data/routes.ts`.
- **What stays:** the number of days, the rest day and the marathon nights,
  and each day's temperature and nightfall (they belong to the date). So the
  calendar, the results and old saves still line up.
- **Everything reads the route:** what the raid asks for, a customer's budget,
  the rock and stuck lines, the next-raid test (a ghost from another route is
  not compared), the rivals and the scenery. Use `raidOf(state)` for a raid
  under way and `nextRaid(career)` for the next one, never `RAIDS[id].stages`.
- **On the Career tab**, the next raid says what changed since last year ("more
  rock garden (22 km, was 12)") and folds out the days one by one.
- **Saves:** the raid's entry keeps the number its route was drawn from
  (`route`). A raid saved before 1.60 has none and finishes on the old roads.
  Changing how a route is drawn also changes a raid already under way.
