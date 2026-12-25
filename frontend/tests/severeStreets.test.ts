import { describe, expect, it } from 'vitest'
import type { SevereAnalysis } from '../src/lib/contracts'
import { formatStreetName, rankStreets, sortStreets, streetFinding, typeFinding, typeRows, unmatchedNote, type StreetRow } from '../src/lib/severeStreets'

type Corridor = SevereAnalysis['corridors'][number]
const corridor = (name: string, walking: number, biking: number, motor: number, miles = 2): Corridor => ({
  name, miles, severe: { walking, biking, motor },
  perMile: { all: null, walking: walking / miles, biking: null, motor: null },
})
const row = (name: string, count: number): StreetRow => ({ name: name.toUpperCase(), label: name, count, walkingOrBiking: count, motor: 0, miles: 2, perMile: null })
const group = (key: string, label: string, miles: number, walking: number, biking: number, motor: number) => ({ key, label, miles, severe: { walking, biking, motor } })

describe('formatStreetName', () => {
  it.each([
    ['RAINIER AVE S', 'Rainier Ave S'],
    ['M L KING JR WAY S', 'M L King Jr Way S'],
    ['15TH AVE NE', '15th Ave NE'],
    ['E MARGINAL WAY S', 'E Marginal Way S'],
    ['1ST AVE', '1st Ave'],
    ['22ND AVE', '22nd Ave'],
    ['23RD AVE E', '23rd Ave E'],
    ['NE 145TH ST', 'NE 145th St'],
    ['SR99 SB', 'SR99 SB'],
    ['1 AV-W SEA BR WB ON RP', '1 Av-W Sea Br WB On Rp'],
    ['HIGHLAND PARK WAY SW', 'Highland Park Way SW'],
  ])('%s', (name, expected) => expect(formatStreetName(name)).toBe(expected))
})

describe('rankStreets', () => {
  const corridors = [corridor('B ST', 5, 0, 5), corridor('A ST', 5, 0, 5), corridor('C ST', 0, 9, 0), corridor('D ST', 0, 0, 3)]

  it('ranks all modes by total, ties by name', () => {
    expect(rankStreets(corridors, null).map((item) => [item.name, item.count])).toEqual([['A ST', 10], ['B ST', 10], ['C ST', 9], ['D ST', 3]])
  })

  it('re-ranks for a mode, drops zero counts and reads that mode per-mile figure', () => {
    const walking = rankStreets(corridors, 'walking')
    expect(walking.map((item) => [item.name, item.count])).toEqual([['A ST', 5], ['B ST', 5]])
    expect(walking[0]?.perMile).toBe(2.5)
    expect(rankStreets(corridors, 'biking').map((item) => item.name)).toEqual(['C ST'])
  })

  it('keeps at most the limit and splits walking or biking from motor vehicle only', () => {
    const many = Array.from({ length: 20 }, (_, index) => corridor(`S${String(index).padStart(2, '0')} ST`, 1, 1, index))
    expect(rankStreets(many, null)).toHaveLength(15)
    expect(rankStreets(corridors, null)[0]).toMatchObject({ walkingOrBiking: 5, motor: 5, label: 'A St' })
  })
})

describe('streetFinding', () => {
  it('says the top two stand apart from the third', () => {
    expect(streetFinding([row('Rainier Ave S', 74), row('Aurora Ave N', 70), row('M L King Jr Way S', 38)], 1269, null).heading).toBe('Rainier Ave S and Aurora Ave N stand apart, with 74 and 70')
  })

  it('names one street when the second is not clearly above the third', () => {
    expect(streetFinding([row('A', 74), row('B', 30), row('C', 28)], 300, null).heading).toBe('A has the most, with 74')
    expect(streetFinding([row('A', 74)], 74, null).heading).toBe('A has the most, with 74')
  })

  it('treats exactly 1.5 times the third as standing apart', () => {
    expect(streetFinding([row('A', 24), row('B', 18), row('C', 12)], 100, null).heading).toBe('A and B stand apart, with 24 and 18')
    expect(streetFinding([row('A', 24), row('B', 17), row('C', 12)], 100, null).heading).toBe('A has the most, with 24')
  })

  it('does not let small counts stand apart', () => {
    expect(streetFinding([row('Roosevelt Way NE', 7), row('2nd Ave', 6), row('C', 4)], 147, 'biking').heading).toBe('Roosevelt Way NE has the most, with 7')
    expect(streetFinding([row('A', 19), row('B', 18), row('C', 3)], 100, null).heading).toBe('A has the most, with 19')
  })

  it('sorts by per mile with uncalculated streets last', () => {
    const rows = [{ ...row('Long', 74), perMile: 9.2 }, { ...row('Unknown', 40), perMile: null }, { ...row('Short', 21), perMile: 13.8 }]
    expect(sortStreets(rows, 'perMile').map((item) => item.label)).toEqual(['Short', 'Long', 'Unknown'])
    expect(sortStreets(rows, 'count')).toEqual(rows)
  })

  it('handles ties for first', () => {
    expect(streetFinding([row('A', 20), row('B', 20), row('C', 15)], 100, null).heading).toBe('A and B tie for the most, with 20 each')
    expect(streetFinding([row('A', 20), row('B', 20), row('C', 5)], 100, null).heading).toBe('A and B stand apart, with 20 each')
    expect(streetFinding([row('A', 20), row('B', 20), row('C', 20), row('D', 20)], 100, null).heading).toBe('4 streets tie for the most, with 20 each')
  })

  it('makes no ranking claim when the leader has fewer than five collisions', () => {
    expect(streetFinding([row('A', 4), row('B', 2)], 4, 'biking').heading).toBe('4 severe collisions involving people biking')
    expect(streetFinding([], 1, null).heading).toBe('1 severe collision')
    expect(streetFinding([row('A', 5)], 5, null).heading).toBe('A has the most, with 5')
  })
})

describe('street types', () => {
  const groups = [
    group('principal', 'Principal arterial', 186.76, 239, 50, 351),
    group('minor', 'Minor arterial', 178.81, 121, 55, 151),
    group('collector', 'Collector arterial', 140.37, 32, 18, 42),
    group('not-arterial', 'Not an arterial', 1299.23, 69, 24, 111),
    group('highway', 'Highway or freeway', 109.06, 0, 0, 5),
    group('other', 'Other or unclassified', 0, 0, 0, 0),
  ]

  it('computes shares over street miles and matched collisions, and omits empty types', () => {
    const { rows, matched } = typeRows(groups, null)
    expect(matched).toBe(1268)
    expect(rows.map((item) => item.key)).not.toContain('other')
    expect(rows[0]!.mileShare).toBeCloseTo(0.0976, 3)
    expect(rows[0]!.severeShare).toBeCloseTo(0.5047, 3)
  })

  it('keeps a type with miles but no collisions for a mode', () => {
    const { rows } = typeRows(groups, 'biking')
    expect(rows.find((item) => item.key === 'highway')).toMatchObject({ count: 0, severeShare: 0 })
  })

  it('names the arterial type with the most collisions relative to its miles', () => {
    const { rows, matched } = typeRows(groups, null)
    expect(typeFinding(rows, matched, null).heading).toBe('Principal arterials are 10% of street miles and 50% of severe collisions')
    const biking = typeRows(groups, 'biking')
    expect(typeFinding(biking.rows, biking.matched, 'biking').heading).toBe('Minor arterials are 9% of street miles and 37% of severe collisions involving people biking')
  })

  it('uses the right plural for each arterial type', () => {
    const minor = typeRows([group('principal', 'P', 100, 1, 0, 1), group('minor', 'M', 10, 15, 0, 15), group('not-arterial', 'N', 500, 5, 0, 5)], null)
    expect(typeFinding(minor.rows, minor.matched, null).heading).toBe('Minor arterials are 2% of street miles and 71% of severe collisions')
    const collector = typeRows([group('collector', 'C', 10, 20, 0, 20), group('not-arterial', 'N', 500, 5, 0, 5)], null)
    expect(typeFinding(collector.rows, collector.matched, null).heading).toMatch(/^Collector arterials are/)
  })

  it('claims nothing below 30 matched collisions or when no arterial type is over-represented', () => {
    const few = typeRows([group('principal', 'P', 10, 10, 0, 10), group('not-arterial', 'N', 90, 5, 0, 4)], null)
    expect(few.matched).toBe(29)
    expect(typeFinding(few.rows, few.matched, null).heading).toBe('Too few collisions to compare street types')
    const flat = typeRows([group('principal', 'P', 10, 10, 0, 10), group('not-arterial', 'N', 90, 90, 0, 90)], null)
    expect(typeFinding(flat.rows, flat.matched, null).heading).toBe('No arterial type has more of the severe collisions than of the street miles')
  })

  it('says how many collisions could not be matched', () => {
    expect(unmatchedNote({ walking: 0, biking: 0, motor: 1 }, null)).toBe('1 collision could not be matched to a street.')
    expect(unmatchedNote({ walking: 2, biking: 0, motor: 1 }, null)).toBe('3 collisions could not be matched to a street.')
    expect(unmatchedNote({ walking: 2, biking: 0, motor: 1 }, 'biking')).toBe('Every severe collision was matched to a street.')
  })
})
