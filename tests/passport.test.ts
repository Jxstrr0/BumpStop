// The Longlight Passport stamp (persist/passport.ts): numbers from the career, never a name, and a
// stamp the Passport's rules accept (the kit's makeStamp returns null otherwise).
import { describe, expect, it } from 'vitest'
import { careerStamp } from '../src/persist/passport'
import type { CareerState } from '../src/sim/career'

const career = (over: Partial<CareerState> = {}): CareerState =>
  ({ season: 2, year: 1988, rep: 40, longOne: [], stats: { raids: 9, wins: 2, podiums: 5, contracts: 3 }, ...over }) as unknown as CareerState

describe('Longlight Passport stamp', () => {
  it('no career, no stamp', () => {
    expect(careerStamp(null)).toBeNull()
  })

  it('numbers from the career', () => {
    const s = careerStamp(career())!
    expect(s.game).toBe('bumpstop')
    expect(s.headline).toBe('Season 3, 1988')
    expect(Object.fromEntries(s.stats.map((x) => [x.id, x.value]))).toMatchObject({ raids: 9, wins: 2, podiums: 5, contracts: 3, rep: 40 })
    expect(s.flags ?? []).not.toContain('career_complete')
  })

  it('a Long One win marks a finished career', () => {
    const s = careerStamp(career({ longOne: [1989] }))!
    expect(s.flags).toContain('career_complete')
    expect(s.stats.find((x) => x.id === 'long_one')?.value).toBe(1)
  })
})
