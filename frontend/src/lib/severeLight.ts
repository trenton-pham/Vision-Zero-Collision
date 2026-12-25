import type { SevereAnalysis } from './contracts'
import { countFor, modeInvolving, plural, TIME_PATTERN_MIN, type SevereMode } from './severeFindings'

// Below this many known-light collisions a month's share swings on one or two cases, so it gets no percentage and cannot be the highest or lowest month.
export const LIGHT_MONTH_MIN = 10

export const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'] as const
export const monthAbbreviation = (month: number) => MONTH_NAMES[month - 1]!.slice(0, 3)

export type LightMonth = { month: number; dark: number; twilight: number; daylight: number; unknown: number; known: number; darkShare: number | null }

export function lightMonths(months: SevereAnalysis['months'], mode: SevereMode | null): LightMonth[] {
  return months.map((row) => {
    const dark = countFor(row.dark, mode)
    const twilight = countFor(row.twilight, mode)
    const daylight = countFor(row.daylight, mode)
    const known = dark + twilight + daylight
    return { month: row.month, dark, twilight, daylight, unknown: countFor(row.unknown, mode), known, darkShare: known >= LIGHT_MONTH_MIN ? dark / known : null }
  })
}

const percentOf = (share: number) => Math.round(share * 100)

export function lightFinding(rows: LightMonth[], mode: SevereMode | null) {
  const collisions = `severe collisions${mode ? ` ${modeInvolving[mode]}` : ''}`
  const known = rows.reduce((sum, row) => sum + row.known, 0)
  const unknown = rows.reduce((sum, row) => sum + row.unknown, 0)
  const unknownNote = unknown === 0
    ? 'Every collision has a recorded light condition.'
    : `${plural(unknown, 'collision has', 'collisions have')} an unknown light condition and ${unknown === 1 ? 'is' : 'are'} outlined, not counted.`
  const note = `Percentages count only collisions with a known light condition, and need at least ${LIGHT_MONTH_MIN} in a month. ${unknownNote} Partial years are left out so months compare fairly. Winter months also have more hours of darkness.`
  if (known < TIME_PATTERN_MIN) {
    return { heading: 'Too few collisions to compare light conditions', note: `Only ${plural(known, 'collision has', 'collisions have')} a known light condition, which is too few to compare months. ${unknownNote} Partial years are left out.`, highlight: [] as number[] }
  }
  const ranked = rows.filter((row): row is LightMonth & { darkShare: number } => row.darkShare !== null)
  if (ranked.length < 2) {
    return { heading: 'Too few collisions in most months to compare them', note: `Fewer than two months have ${LIGHT_MONTH_MIN} collisions with a known light condition. ${unknownNote} Partial years are left out.`, highlight: [] as number[] }
  }
  const byShare = [...ranked].sort((a, b) => b.darkShare - a.darkShare || b.known - a.known || a.month - b.month)
  const high = byShare[0]!
  const low = byShare.at(-1)!
  if (percentOf(high.darkShare) === percentOf(low.darkShare)) {
    return { heading: `About ${percentOf(high.darkShare)}% of ${collisions} happened after dark in every month`, note, highlight: [] as number[] }
  }
  return { heading: `${percentOf(high.darkShare)}% of ${collisions} in ${MONTH_NAMES[high.month - 1]} happened after dark, and ${percentOf(low.darkShare)}% in ${MONTH_NAMES[low.month - 1]}`, note, highlight: [high.month, low.month] }
}

export const partialMonthsLine = (year: number, dataAsOf: string) =>
  `${year} covers January to ${MONTH_NAMES[Number(dataAsOf.slice(5, 7)) - 1]}, so its months cannot be compared. Add an earlier year to see darkness by month.`
