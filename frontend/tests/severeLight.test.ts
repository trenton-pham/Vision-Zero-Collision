import { describe, expect, it } from 'vitest'
import type { ModeCounts, SevereAnalysis } from '../src/lib/contracts'
import { lightFinding, lightMonths, partialMonthsLine } from '../src/lib/severeLight'

const counts = (motor: number, walking = 0, biking = 0): ModeCounts => ({ walking, biking, motor })
const month = (index: number, dark: number, twilight: number, daylight: number, unknown = 0): SevereAnalysis['months'][number] => ({
  month: index, dark: counts(dark), twilight: counts(twilight), daylight: counts(daylight), unknown: counts(unknown),
})
const year = (known: number[], unknown = 0) => known.map((dark, index) => month(index + 1, dark, 0, 100 - dark, unknown))

describe('lightFinding', () => {
  it('names the months with the highest and lowest after-dark share', () => {
    const months = [month(1, 20, 1, 20, 2), month(6, 32, 4, 60, 7), month(12, 68, 5, 22, 4)]
    const finding = lightFinding(lightMonths(months, null), null)
    expect(finding.heading).toBe('72% of severe collisions in December happened after dark, and 33% in June')
    expect(finding.highlight).toEqual([12, 6])
    expect(lightFinding(lightMonths(months, null), 'biking').heading).toContain('severe collisions involving people biking in December')
    expect(finding.note).toContain('13 collisions have an unknown light condition and are outlined but not counted in the percentages.')
  })

  it('uses the share among known light only and ignores the unknown', () => {
    const [row] = lightMonths([month(1, 10, 0, 10, 80)], null)
    expect(row?.darkShare).toBe(0.5)
  })

  it('gives a month under ten known-light collisions no share and keeps it out of the heading', () => {
    const months = [month(1, 9, 0, 0), month(2, 5, 0, 5), month(3, 8, 0, 12), month(4, 0, 0, 9)]
    const rows = lightMonths(months, null)
    expect(rows.map((row) => row.darkShare)).toEqual([null, 0.5, 0.4, null])
    expect(lightFinding(rows, null).heading).toBe('50% of severe collisions in February happened after dark, and 40% in March')
  })

  it('falls back below 30 known-light collisions overall', () => {
    const finding = lightFinding(lightMonths([month(1, 10, 0, 10), month(2, 5, 0, 4)], null), null)
    expect(finding.heading).toBe('Too few collisions to compare light conditions')
    expect(finding.note).toContain('Only 29 collisions have a known light condition')
  })

  it('falls back when fewer than two months reach ten', () => {
    const rows = lightMonths([month(1, 40, 0, 20), month(2, 4, 0, 4), month(3, 3, 0, 3)], null)
    expect(lightFinding(rows, null).heading).toBe('Too few collisions in most months to compare them')
  })

  it('does not name two months when the shares round to the same percent', () => {
    const rows = lightMonths([month(1, 20, 0, 20), month(2, 21, 0, 21)], null)
    expect(lightFinding(rows, null).heading).toBe('About 50% of severe collisions happened after dark in every month')
  })

  it('applies the mode filter before counting', () => {
    const only = (mode: keyof ModeCounts) => ({ ...month(1, 0, 0, 0), dark: { ...counts(0), [mode]: 12 }, daylight: { ...counts(0), [mode]: 12 } })
    expect(lightMonths([only('biking')], 'biking')[0]?.known).toBe(24)
    expect(lightMonths([only('biking')], 'walking')[0]?.known).toBe(0)
    expect(lightMonths(year([50]), null)[0]).toMatchObject({ dark: 50, known: 100 })
  })

  it('states when nothing has an unknown light condition', () => {
    expect(lightFinding(lightMonths(year([60, 40]), null), null).note).not.toContain('unknown light condition')
  })
})

describe('partialMonthsLine', () => {
  it('explains the partial year in months', () => {
    expect(partialMonthsLine(2026, '2026-08-31')).toBe('2026 covers January to August, so its months cannot be compared. Add an earlier year to see darkness by month.')
  })
})
