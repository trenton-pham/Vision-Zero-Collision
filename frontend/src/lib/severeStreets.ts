import type { ModeCounts, SevereAnalysis } from './contracts'
import { integer } from './format'
import { countFor, modeInvolving, plural, TIME_PATTERN_MIN, type SevereMode } from './severeFindings'

// Mirrors SevereCorridor's per-mile rule in backend/app/severe.py.
export const PER_MILE_MIN_COUNT = 5
export const PER_MILE_MIN_MILES = 1

// A street ranking needs a leader with this many collisions. Below it the heading only counts collisions.
export const STREET_CLAIM_MIN = 5
// The top two streets "stand apart" when the second has at least this many times the third's collisions.
export const STAND_APART_RATIO = 1.5
// Below this a few collisions could reorder the list, so no two streets "stand apart".
export const STAND_APART_MIN = 20

const UPPERCASE_WORDS = new Set(['N', 'S', 'E', 'W', 'NE', 'NW', 'SE', 'SW', 'NB', 'SB', 'EB', 'WB'])
const ORDINAL = /^(\d+)(ST|ND|RD|TH)$/

function formatWord(word: string) {
  if (word.length === 1 || UPPERCASE_WORDS.has(word)) return word
  const ordinal = ORDINAL.exec(word)
  if (ordinal) return `${ordinal[1]}${ordinal[2]!.toLowerCase()}`
  if (/\d/.test(word)) return word
  return word[0] + word.slice(1).toLowerCase()
}

export const formatStreetName = (name: string) => name.split(' ').map((word) => word.split('-').map(formatWord).join('-')).join(' ')

export type StreetRow = { name: string; label: string; count: number; walkingOrBiking: number; motor: number; miles: number; perMile: number | null }

export function rankStreets(corridors: SevereAnalysis['corridors'], mode: SevereMode | null, limit = 15): StreetRow[] {
  return corridors
    .map((corridor) => ({
      name: corridor.name,
      label: formatStreetName(corridor.name),
      count: countFor(corridor.severe, mode),
      walkingOrBiking: corridor.severe.walking + corridor.severe.biking,
      motor: corridor.severe.motor,
      miles: corridor.miles,
      perMile: corridor.perMile[mode ?? 'all'],
    }))
    .filter((row) => row.count > 0)
    .sort((a, b) => b.count - a.count || (a.name < b.name ? -1 : 1))
    .slice(0, limit)
}

export type StreetSort = 'count' | 'perMile'
export const sortStreets = (rows: StreetRow[], by: StreetSort) => by === 'count' ? rows : [...rows].sort((a, b) => (b.perMile ?? -1) - (a.perMile ?? -1))

export const perMileExplanation = `A dash means the street has fewer than ${PER_MILE_MIN_COUNT} severe collisions or under ${PER_MILE_MIN_MILES} mile, too few for a per-mile figure.`

export function streetFinding(rows: StreetRow[], total: number, mode: SevereMode | null) {
  const involving = mode ? ` ${modeInvolving[mode]}` : ''
  const [first, second, third] = rows
  if (!first || first.count < STREET_CLAIM_MIN) {
    return { heading: `${plural(total, 'severe collision', 'severe collisions')}${involving}` }
  }
  const tied = rows.filter((row) => row.count === first.count)
  if (tied.length >= 3) {
    return { heading: `${tied.length} streets tie for the most, with ${integer.format(first.count)} each` }
  }
  const apart = second !== undefined && first.count >= STAND_APART_MIN && second.count >= STAND_APART_RATIO * (third?.count ?? 0)
  if (apart && second) {
    const counts = first.count === second.count ? `${integer.format(first.count)} each` : `${integer.format(first.count)} and ${integer.format(second.count)}`
    return { heading: `${first.label} and ${second.label} stand apart, with ${counts}` }
  }
  if (tied.length === 2 && second) {
    return { heading: `${first.label} and ${second.label} tie for the most, with ${integer.format(first.count)} each` }
  }
  return { heading: `${first.label} has the most, with ${integer.format(first.count)}` }
}

type Group = SevereAnalysis['streetTypes'][number]
export type TypeRow = { key: string; label: string; miles: number; count: number; perMile: number | null; mileShare: number; severeShare: number }

export function typeRows(groups: Group[], mode: SevereMode | null) {
  const miles = groups.reduce((sum, group) => sum + group.miles, 0)
  const matched = groups.reduce((sum, group) => sum + countFor(group.severe, mode), 0)
  const rows: TypeRow[] = groups
    .filter((group) => group.miles > 0 || countFor(group.severe, mode) > 0)
    .map((group) => ({
      key: group.key,
      label: group.label,
      miles: group.miles,
      count: countFor(group.severe, mode),
      perMile: countFor(group.severe, mode) >= PER_MILE_MIN_COUNT && group.miles >= PER_MILE_MIN_MILES ? countFor(group.severe, mode) / group.miles : null,
      mileShare: miles === 0 ? 0 : group.miles / miles,
      severeShare: matched === 0 ? 0 : countFor(group.severe, mode) / matched,
    }))
  return { rows, matched }
}

const ARTERIAL_PLURALS: Record<string, string> = { principal: 'Principal arterials', minor: 'Minor arterials', collector: 'Collector arterials' }

function wholePercent(share: number) {
  const percent = share * 100
  return percent > 0 && percent < 1 ? '<1%' : `${Math.round(percent)}%`
}

export function typeFinding(rows: TypeRow[], matched: number, mode: SevereMode | null) {
  if (matched < TIME_PATTERN_MIN) {
    return { heading: 'Too few collisions to compare street types', lead: null }
  }
  const lead = rows
    .filter((row) => row.key in ARTERIAL_PLURALS && row.mileShare > 0 && row.count > 0)
    .sort((a, b) => b.severeShare / b.mileShare - a.severeShare / a.mileShare)[0]
  if (!lead || lead.severeShare <= lead.mileShare) {
    return { heading: 'No arterial type has more of the severe collisions than of the street miles', lead: null }
  }
  const involving = mode ? ` ${modeInvolving[mode]}` : ''
  return { heading: `${ARTERIAL_PLURALS[lead.key]} are ${wholePercent(lead.mileShare)} of street miles and ${wholePercent(lead.severeShare)} of severe collisions${involving}`, lead }
}

export const unmatchedNote = (unmatched: ModeCounts, mode: SevereMode | null) => {
  const count = countFor(unmatched, mode)
  return count === 0 ? 'Every severe collision was matched to a street.' : `${plural(count, 'collision', 'collisions')} could not be matched to a street.`
}
