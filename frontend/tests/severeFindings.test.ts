import { describe, expect, it } from 'vitest'
import type { ModeCounts, SevereAnalysis } from '../src/lib/contracts'
import { blockLabel, filterSummary, formatShare, parseSevereMode, partialCoverage, severeLede, shadeStep, timeGrid, trendFinding, whenFinding, whoHeading } from '../src/lib/severeFindings'

const counts = (walking: number, biking: number, motor: number): ModeCounts => ({ walking, biking, motor })
const annual = (year: number, severe: number, damage: number, isPartial = false) => ({ year, isPartial, severe: counts(severe, 0, 0), propertyDamageOnly: damage })

function times(perBlock: number[], mode: keyof ModeCounts = 'motor'): SevereAnalysis['times'] {
  return perBlock.flatMap((total, block) => Array.from({ length: 7 }, (_, day) => ({
    day, startHour: block * 3, severe: { ...counts(0, 0, 0), [mode]: day === 0 ? total : 0 },
  })))
}

describe('severeLede', () => {
  const lede = (total: number, fatal: number, start: number, end: number) => severeLede(counts(0, 0, total), counts(0, 0, fatal), start, end)

  it('says how many collisions were fatal', () => {
    expect(lede(1269, 143, 2021, 2025)).toBe('1,269 collisions from 2021 to 2025 were recorded with a serious injury or a death, 143 of them fatal.')
    expect(lede(246, 0, 2025, 2025)).toBe('246 collisions in 2025 were recorded with a serious injury or a death, none of them fatal.')
    expect(lede(0, 0, 2025, 2025)).toBe('No collisions in 2025 were recorded with a serious injury or a death.')
  })
})

describe('filterSummary', () => {
  it('counts the selected mode, or says what the filter does', () => {
    expect(filterSummary(counts(461, 147, 661), counts(76, 10, 57), 'biking')).toBe('147 severe collisions are counted as biking, 10 of them fatal.')
    expect(filterSummary(counts(1, 0, 0), counts(0, 0, 0), 'walking')).toBe('1 severe collision is counted as walking, none of them fatal.')
    expect(filterSummary(counts(461, 147, 661), counts(76, 10, 57), null)).toBe('Filters time of day, darkness, streets and street type.')
  })
})

describe('whoHeading', () => {
  it('leads with the fatal share when there are enough deaths', () => {
    expect(whoHeading(counts(461, 147, 661), counts(76, 10, 57))).toBe('People walking are in 53% of fatal collisions and 36% of severe ones')
  })

  it('uses only the severe share below 30 fatal collisions', () => {
    expect(whoHeading(counts(83, 38, 125), counts(17, 2, 10))).toBe('People walking are in 34% of severe collisions')
  })

  it('names biking when it has more severe collisions than walking', () => {
    expect(whoHeading(counts(10, 40, 50), counts(5, 10, 15))).toBe('People biking are in 33% of fatal collisions and 40% of severe ones')
  })

  it('falls back without a non-motor severe collision', () => {
    expect(whoHeading(counts(0, 0, 5), counts(0, 0, 1))).toBe('Serious and fatal collisions by mode')
  })
})

describe('time of day', () => {
  it('labels blocks as readers say them', () => {
    expect([0, 3, 9, 12, 15, 21].map(blockLabel)).toEqual(['12–3 am', '3–6 am', '9 am–noon', 'Noon–3 pm', '3–6 pm', '9 pm–12 am'])
  })

  it('finds the six-hour pair with the most severe collisions among known hours', () => {
    const grid = timeGrid(times([160, 66, 86, 113, 163, 252, 219, 183]), null)
    expect(grid.known).toBe(1242)
    expect(whenFinding(grid, 27, null)).toEqual({
      heading: '38% of severe collisions happen between 3 pm and 9 pm',
      note: 'A stronger shade means more severe collisions. 27 severe collisions have no recorded hour and are left out of the grid.',
    })
  })

  it('wraps past midnight and names the mode', () => {
    const grid = timeGrid(times([100, 5, 5, 5, 5, 5, 5, 100], 'walking'), 'walking')
    expect(whenFinding(grid, 1, 'walking').heading).toBe('87% of severe collisions involving people walking happen between 9 pm and 3 am')
    expect(whenFinding(grid, 1, 'walking').note).toContain('1 severe collision has no recorded hour and is left out')
  })

  it('ends a pair at midnight in words', () => {
    expect(whenFinding(timeGrid(times([0, 0, 0, 0, 0, 0, 100, 100]), null), 0, null).heading).toBe('100% of severe collisions happen between 6 pm and midnight')
  })

  it('claims no pattern below 30 known-hour collisions and still states the unknown count', () => {
    const grid = timeGrid(times([4, 2, 0, 0, 3, 10, 9, 1]), null)
    expect(grid.known).toBe(29)
    expect(whenFinding(grid, 3, null)).toEqual({
      heading: 'Too few collisions to show a time pattern',
      note: 'Only 29 severe collisions have a recorded hour, which is too few to show a pattern. 3 severe collisions have no recorded hour and are left out of the grid.',
    })
    expect(whenFinding(timeGrid(times([0, 0, 0, 0, 0, 0, 0, 0]), null), 2, null).note).toContain('No severe collisions have a recorded hour')
    expect(whenFinding(timeGrid(times([30, 0, 0, 0, 0, 0, 0, 0]), null), 0, null).heading).toContain('100%')
  })

  it('adds a weekend peak outside the headline hours', () => {
    const data = times([0, 5, 5, 5, 5, 100, 100, 5]).map((cell) => cell.startHour === 0 ? { ...cell, severe: counts(0, 0, cell.day >= 5 ? 20 : 10) } : cell)
    const finding = whenFinding(timeGrid(data, null), 0, null)
    expect(finding.heading).toContain('between 3 pm and 9 pm')
    expect(finding.note).toMatch(/^Between midnight and 3 am, 44% fall on a Saturday or Sunday\. /)
  })

  it('shades with exactly five steps relative to the busiest cell', () => {
    expect([0, 9, 10, 20, 30, 49, 50].map((count) => shadeStep(count, 50))).toEqual([0, 0, 1, 2, 3, 4, 4])
    expect(shadeStep(0, 0)).toBe(0)
  })
})

describe('trendFinding', () => {
  const six = (severe: number[], damage: number[]) => severe.map((value, index) => annual(2015 + index, value, damage[index]!))
  const steady = (first: number, last: number) => [first, first, first, last, last, last]

  it.each([
    [steady(100, 120), steady(100, 50), 'Severe collisions rose 20% while minor-crash records fell 50%'],
    [steady(100, 120), steady(100, 130), 'Severe collisions rose 20% and minor-crash records rose 30%'],
    [steady(100, 80), steady(100, 50), 'Severe collisions fell 20% and minor-crash records fell 50%'],
    [steady(100, 100), steady(100, 50), 'Severe collisions stayed the same while minor-crash records fell 50%'],
    [steady(1000, 1002), steady(100, 100), 'Severe collisions and minor-crash records both stayed about the same'],
    [steady(0, 4), steady(100, 80), 'Severe collisions rose from 0 to 4 while minor-crash records fell 20%'],
  ])('words six complete years %#', (severe, damage, heading) => {
    expect(trendFinding(six(severe, damage)).heading).toBe(heading)
  })

  it('averages three years at each end, so one unusual year does not set the claim', () => {
    const result = trendFinding([...six([162, 203, 195, 186, 299, 246, 246], [900, 900, 900, 700, 450, 450, 450]), annual(2026, 1, 1, true)])
    expect(result.heading).toBe('Severe collisions rose 41% while minor-crash records fell 50%')
    expect(result.note).toBe('Compares the yearly average for 2015–2017 with 2019–2021.')
    expect(result.damageFell).toBe(true)
  })

  it('states counts instead of a percentage below six complete years', () => {
    const result = trendFinding([annual(2021, 221, 5764), annual(2022, 257, 5278), annual(2025, 246, 3800), annual(2026, 1, 1, true)])
    expect(result.heading).toBe('Severe collisions went from 221 to 246 while minor-crash records went from 5,764 to 3,800')
    expect(result.note).toContain('Compares 2021 with 2025, the first and last complete years selected.')
    expect(trendFinding([annual(2024, 246, 10), annual(2025, 246, 9)]).heading).toContain('Severe collisions stayed at 246')
  })

  it('does not say minor crashes fell when they rose', () => {
    expect(trendFinding([annual(2021, 100, 100), annual(2022, 90, 120)]).damageFell).toBe(false)
  })

  it('falls back with fewer than two complete years', () => {
    expect(trendFinding([annual(2026, 5, 5, true)]).heading).toBe('Choose two complete years to compare severe collisions with minor-crash records')
    expect(trendFinding([annual(2025, 5, 5), annual(2026, 5, 5, true)]).heading).toContain('Choose two complete years')
  })
})

describe('small helpers', () => {
  it('parses only known modes', () => {
    expect([null, '', 'bogus', 'walking', 'biking', 'motor'].map(parseSevereMode)).toEqual([null, null, null, 'walking', 'biking', 'motor'])
  })

  it('formats shares and the partial-year coverage', () => {
    expect([formatShare(0.0547), formatShare(0.363), formatShare(0.0001), formatShare(0)]).toEqual(['5.5%', '36.3%', '<0.1%', '0.0%'])
    expect(partialCoverage(2026, '2026-08-31')).toBe('Jan–Aug')
    expect(partialCoverage(2025, '2026-08-31')).toBe('Partial')
  })
})
