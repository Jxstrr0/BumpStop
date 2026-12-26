/**
 * The career screens' words (plan PR 9b): dates, rival names and every kind
 * of news line, so a career save never shows a blank or a raw key.
 */
import { describe, expect, it } from 'vitest'
import { CAREER } from '../src/data/career'
import { CLASSES } from '../src/data/classes'
import { newSave, readSave } from '../src/persist/save'
import { newCareer, settle } from '../src/sim/career'

describe('the career screens', () => {
  it('write dates, rival names and news in words', async () => {
    const { dateText, newsText, whoName } = await import('../src/ui/career')
    expect(dateText(1985, 1)).toBe('1 January')
    expect(dateText(1985, 130)).toBe('10 May')
    expect(whoName('brannigan7')).toBe('Tundra Dogs #7')
    expect(whoName('privateer31')).toBe('Privateer #31')
    expect(whoName('you')).toBe('Your truck')
    expect(whoName('you', 44)).toContain('#44')
    const c = newCareer(5)
    while (c.year < 1990) settle(c, null)
    const kinds = new Set(c.news.map((n) => n.kind))
    expect(kinds.has('winner')).toBe(true)
    for (const n of c.news) {
      const text = newsText(n)
      expect(text.length, n.kind).toBeGreaterThan(10)
      expect(text).not.toMatch(/\{|career\.|undefined/)
    }
    const samples = [
      newsText({ kind: 'result', year: 1985, raid: 'summerSprint', cls: CLASSES[0]!.id, job: 'own', pos: 2, of: 5, money: -300, rep: 3 }),
      newsText({ kind: 'result', year: 1985, raid: 'longOne', cls: 'sxs', job: 'contract', pos: null, of: 5, money: 0, rep: 0 }),
      newsText({ kind: 'copied', year: 1990, team: 'highbank', cls: 'light4x4', slots: ['dampers', 'tires'], from: 'you' }),
      newsText({ kind: 'newParts', year: 1990, parts: ['remoteReservoir'] }),
      newsText({ kind: 'sponsor', year: 1990, sponsor: 0 }),
      newsText({ kind: 'broke', year: 1990 }),
      newsText({ kind: 'longOne', year: 1999 }),
      newsText({ kind: 'skipped', year: 1990, raid: 'autumnRaid' }),
    ]
    for (const text of samples) expect(text).not.toMatch(/\{|career\.|undefined/)
    expect(samples[0]).toContain('2nd of 5')
    expect(samples[2]).toContain('copied your dampers, tires')
  })

  it('news from an old save, or an odd one, can always be put into words', async () => {
    const { newsText } = await import('../src/ui/career')
    const odd: Record<string, unknown>[] = [
      // Before 1.42 a rival could copy a light bar, spot lamps or a spares kit: slots the game no longer has.
      { kind: 'copied', year: 1988, team: 'brannigan', cls: 'light4x4', slots: ['lightBar'], from: 'you' },
      { kind: 'copied', year: 1988, team: 'brannigan', cls: 'light4x4', slots: ['tires', 'spares'], from: 'you' },
      { kind: 'copied', year: 1988, team: 'brannigan', cls: 'light4x4', from: 'you' },
      { kind: 'copied', year: 1988, team: 'nobody', cls: 'light4x4', slots: ['tires'], from: 'you' },
      { kind: 'skipped', year: 1988, raid: 'nope' },
      { kind: 'result', year: 1988, raid: 'constructor', cls: 'light4x4', job: 'own', pos: 1, of: 5, money: 0, rep: 0 },
      { kind: 'newParts', year: 1988 },
      { kind: 'event', year: 1988, contest: 'hillClimb', cls: 'light4x4', pos: 1 },
      { kind: 'series', year: 1988, contest: 'hillClimb', cls: 'light4x4', points: 9 },
      { kind: 'skipped', raid: 'autumnRaid' },
    ]
    const save = { ...newSave(), career: { ...newCareer(1), news: odd as never } }
    const { news } = readSave(JSON.parse(JSON.stringify(save))).career!
    for (const n of news) expect(newsText(n)).not.toMatch(/undefined|NaN/)
    // Only the line that still names a slot the game has is left, without the one that's gone.
    expect(news).toEqual([{ kind: 'copied', year: 1988, team: 'brannigan', cls: 'light4x4', slots: ['tires'], from: 'you' }])
  })

  it('every line the game writes itself is kept', () => {
    const c = newCareer(3)
    for (let k = 0; k < 14; k++) settle(c, null)
    c.news.unshift(
      { kind: 'result', year: 1986, raid: 'longOne', cls: 'heavy', job: 'contract', pos: null, of: 5, money: 0, rep: 0 },
      { kind: 'event', year: 1986, contest: 'hillClimb', round: 1, cls: 'heavy', pos: null, of: 4, money: -300, rep: 0 },
      { kind: 'series', year: 1986, contest: 'hillClimb', cls: 'heavy', who: 'you', points: 30 },
      { kind: 'sponsor', year: 1986, sponsor: 0 },
      { kind: 'broke', year: 1986 },
      { kind: 'longOne', year: 1986 },
    )
    const save = { ...newSave(), career: c }
    expect(readSave(JSON.parse(JSON.stringify(save))).career!.news).toEqual(c.news.slice(0, CAREER.logLength))
  })
})
