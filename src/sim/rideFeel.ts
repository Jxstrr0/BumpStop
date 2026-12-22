/**
 * How well a truck rides on each kind of ground, and so how fast its driver
 * takes it (1.54, `src/data/rideFeel.ts` says why). Pure and seeded: the
 * same truck always gets the same answer.
 */
import type { ClassId } from '../data/classes'
import { WINTER_GROUND } from '../data/ground'
import { STEADY_KMH, type RaidGround } from '../data/raids'
import type { RideSetup } from '../data/ride'
import { RIDE_FEEL } from '../data/rideFeel'
import { buildTruck, stockBuild, type BuiltTruck } from './build'
import { detPow } from './det'
import { buildProfile, type Profile } from './ground'
import { CORNERS, DT, emptyForces, enterSection, restingState, rideParams, stepRide } from './ride'
import { hashString, Rng } from './rng'
import { fromCelsius, kmhToMs } from './units'

const roads = new Map<RaidGround, Profile>()
/** Scores already worked out, by class, ground and ride setup. */
const scores = new Map<string, number>()
const stockScores = new Map<string, number>()

function road(ground: RaidGround, length: number): Profile {
  let p = roads.get(ground)
  if (!p) roads.set(ground, (p = buildProfile(ground, length, new Rng(hashString(`${RIDE_FEEL.seed}:${ground}`)))))
  return p
}

/** Drive the stretch and score it: the shake times the loss of grip, squared (lower is better). */
function drive(setup: RideSetup, cls: ClassId, ground: RaidGround, length: number): number {
  const season = WINTER_GROUND.includes(ground) ? 'winter' : 'summer'
  const profile = road(ground, length)
  const p = rideParams(setup)
  const s = restingState(fromCelsius(RIDE_FEEL.airC[season]), fromCelsius(RIDE_FEEL.oilC[season]))
  enterSection(s, p, profile)
  const f = emptyForces()
  const speed = kmhToMs(STEADY_KMH[cls][ground])
  const steps = Math.floor((profile.length - setup.cgToFront - setup.cgToRear) / (speed * DT))
  // Each wheel's push on the road when the truck stands still.
  const rest = p.staticTire.map((squash, i) => squash * p.axle[i]!.tireRate)
  let shake = 0
  let skip = 0
  let { vz, vPitch, vRoll } = s
  for (let n = 0; n < steps; n++) {
    stepRide(s, p, profile, speed, undefined, f)
    const heave = (s.vz - vz) / DT
    const pitch = (s.vPitch - vPitch) / DT
    const roll = (s.vRoll - vRoll) / DT
    shake += heave * heave + pitch * pitch + RIDE_FEEL.rollShare * roll * roll
    ;({ vz, vPitch, vRoll } = s)
    for (let i = 0; i < CORNERS; i++) {
      const lost = 1 - f.tire[i]! / rest[i]!
      if (lost > 0) skip += lost * lost
    }
  }
  return (shake * skip) / (steps * steps)
}

/** The class's stock truck's score on this ground: what every other truck is measured against. */
function stockScore(cls: ClassId, ground: RaidGround, length: number): number {
  const key = `${cls}:${ground}`
  let v = stockScores.get(key)
  if (v === undefined) stockScores.set(key, (v = drive(buildTruck(stockBuild(cls)).ride, cls, ground, length)))
  return v
}

function score(setup: RideSetup, cls: ClassId, ground: RaidGround, length: number): number {
  const key = `${cls}:${ground}:${JSON.stringify(setup)}`
  let v = scores.get(key)
  if (v === undefined) {
    v = drive(setup, cls, ground, length)
    if (scores.size >= RIDE_FEEL.remember) scores.delete(scores.keys().next().value!)
    scores.set(key, v)
  }
  return v
}

/**
 * How much faster (above 1) or slower the driver takes this ground than
 * they'd take it in the class's stock truck, from how the truck rides.
 */
export function rideFeel(truck: BuiltTruck, ground: RaidGround): number {
  const length = RIDE_FEEL.length[ground]
  if (length === undefined) return 1
  const cls = truck.build.cls
  const ratio = score(truck.ride, cls, ground, length) / stockScore(cls, ground, length)
  const [least, most] = RIDE_FEEL.limits
  // The shake and the skip are squares multiplied together, so the fourth root is their middle.
  return Math.min(most, Math.max(least, detPow(ratio, -RIDE_FEEL.exponent / 4)))
}
