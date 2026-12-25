import type { ModeCounts, SevereAnalysis } from './contracts'
import { integer, yearSpan } from './format'

export type SevereMode = keyof ModeCounts
export const SEVERE_MODES: readonly SevereMode[] = ['walking', 'biking', 'motor']

export const PATTERN_MIN = 30
export const modeLabel: Record<SevereMode, string> = { walking: 'Walking', biking: 'Biking', motor: 'Motor vehicle only' }
export const modeSubject: Record<SevereMode, string> = { walking: 'People walking', biking: 'People biking', motor: 'Motor vehicle only' }
export const modeInvolving: Record<SevereMode, string> = { walking: 'involving people walking', biking: 'involving people biking', motor: 'involving only motor vehicles' }

const modeCounted: Record<SevereMode, string> = { walking: 'counted as walking', biking: 'counted as biking', motor: 'counted as motor vehicle only' }

export function parseSevereMode(value: string | null): SevereMode | null {
  return SEVERE_MODES.find((mode) => mode === value) ?? null
}

export const modeTotal = (counts: ModeCounts) => counts.walking + counts.biking + counts.motor
export const countFor = (counts: ModeCounts, mode: SevereMode | null) => mode ? counts[mode] : modeTotal(counts)
export const subjectFor = (mode: SevereMode | null) => mode ? modeSubject[mode] : 'All modes'

export const plural = (count: number, one: string, many: string) => `${integer.format(count)} ${count === 1 ? one : many}`

const ofThemFatal = (fatal: number) => `${fatal === 0 ? 'none' : integer.format(fatal)} of them fatal`

export function severeLede(severe: ModeCounts, fatal: ModeCounts, startYear: number, endYear: number) {
  const total = modeTotal(severe)
  const when = startYear === endYear ? `in ${startYear}` : `from ${startYear} to ${endYear}`
  if (total === 0) return `No collisions ${when} were recorded with a serious injury or a death.`
  return `${plural(total, 'collision', 'collisions')} ${when} ${total === 1 ? 'was' : 'were'} recorded with a serious injury or a death, ${ofThemFatal(modeTotal(fatal))}.`
}

export function filterSummary(severe: ModeCounts, fatal: ModeCounts, mode: SevereMode | null) {
  return mode
    ? `${plural(severe[mode], 'severe collision is', 'severe collisions are')} ${modeCounted[mode]}, ${ofThemFatal(fatal[mode])}.`
    : 'Filters time of day, darkness, streets and street type.'
}

export function share(count: number, total: number) {
  return total === 0 ? 0 : count / total
}

export function formatShare(value: number) {
  if (value > 0 && value < 0.0005) return '<0.1%'
  return `${(value * 100).toFixed(1)}%`
}

function headlineShare(value: number) {
  const percent = value * 100
  return `${percent < 10 ? percent.toFixed(1) : Math.round(percent)}%`
}

export function whoHeading(severe: ModeCounts, fatal: ModeCounts) {
  const lead = severe.biking > severe.walking ? 'biking' : 'walking'
  if (severe[lead] === 0) return 'Serious and fatal collisions by mode'
  const severeShare = headlineShare(share(severe[lead], modeTotal(severe)))
  const deaths = modeTotal(fatal)
  return deaths < PATTERN_MIN
    ? `${modeSubject[lead]} are in ${severeShare} of severe collisions`
    : `${modeSubject[lead]} are in ${headlineShare(share(fatal[lead], deaths))} of fatal collisions and ${severeShare} of severe ones`
}

export function hourLabel(hour: number) {
  const clock = hour % 24
  if (clock === 0) return 'midnight'
  if (clock === 12) return 'noon'
  return `${clock % 12} ${clock < 12 ? 'am' : 'pm'}`
}

export function blockLabel(start: number) {
  const end = (start + 3) % 24
  const suffix = (hour: number) => (hour < 12 ? 'am' : 'pm')
  if (start === 0) return '12–3 am'
  if (start === 9) return '9 am–noon'
  if (start === 12) return 'Noon–3 pm'
  if (start === 21) return '9 pm–12 am'
  return suffix(start) === suffix(end) ? `${start % 12}–${end % 12 || 12} ${suffix(end)}` : `${start % 12 || 12} ${suffix(start)}–${end % 12 || 12} ${suffix(end)}`
}

export const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const
export const HOUR_BLOCKS = [0, 3, 6, 9, 12, 15, 18, 21] as const

export type TimeGrid = { rows: { start: number; counts: number[]; total: number }[]; known: number; max: number }

export function timeGrid(times: SevereAnalysis['times'], mode: SevereMode | null): TimeGrid {
  const rows = HOUR_BLOCKS.map((start) => {
    const counts = WEEKDAYS.map((_, day) => {
      const cell = times.find((item) => item.day === day && item.startHour === start)
      return cell ? countFor(cell.severe, mode) : 0
    })
    return { start, counts, total: counts.reduce((sum, count) => sum + count, 0) }
  })
  return { rows, known: rows.reduce((sum, row) => sum + row.total, 0), max: Math.max(...rows.flatMap((row) => row.counts)) }
}

export const SHADE_STEPS = 5
export function shadeStep(count: number, max: number) {
  return max === 0 ? 0 : Math.min(SHADE_STEPS - 1, Math.floor((count / max) * SHADE_STEPS))
}

// Two of seven days would hold 29% if every day were alike.
const WEEKEND_SHARE_MIN = 0.4

function weekendNote(rows: TimeGrid['rows'], headlineStarts: number[]) {
  const weekend = rows
    .filter((row) => !headlineStarts.includes(row.start) && row.total >= PATTERN_MIN)
    .map((row) => ({ start: row.start, share: (row.counts[5]! + row.counts[6]!) / row.total }))
    .sort((a, b) => b.share - a.share)[0]
  return weekend && weekend.share >= WEEKEND_SHARE_MIN
    ? `Between ${hourLabel(weekend.start)} and ${hourLabel(weekend.start + 3)}, ${Math.round(weekend.share * 100)}% fall on a Saturday or Sunday. `
    : ''
}

export function whenFinding(grid: TimeGrid, unknownHour: number, mode: SevereMode | null) {
  const unknown = unknownHour === 0
    ? 'Every severe collision has a recorded hour.'
    : `${plural(unknownHour, 'severe collision has', 'severe collisions have')} no recorded hour and ${unknownHour === 1 ? 'is' : 'are'} left out of the grid.`
  if (grid.known < PATTERN_MIN) {
    return {
      heading: 'Too few collisions to show a time pattern',
      note: grid.known === 0
        ? `No severe collisions have a recorded hour here, so there is no pattern to show. ${unknown}`
        : `Only ${plural(grid.known, 'severe collision has', 'severe collisions have')} a recorded hour, which is too few to show a pattern. ${unknown}`,
    }
  }
  const sums = grid.rows.map((row, index) => ({ start: row.start, sum: row.total + grid.rows[(index + 1) % grid.rows.length]!.total }))
  const best = sums.reduce((top, item) => (item.sum > top.sum ? item : top))
  const involving = mode ? ` ${modeInvolving[mode]}` : ''
  return {
    heading: `${Math.round((best.sum / grid.known) * 100)}% of severe collisions${involving} happen between ${hourLabel(best.start)} and ${hourLabel(best.start + 6)}`,
    note: `${weekendNote(grid.rows, [best.start, (best.start + 3) % 24])}A stronger shade means more severe collisions. ${unknown}`,
  }
}

export function partialCoverage(year: number, dataAsOf: string) {
  if (year !== Number(dataAsOf.slice(0, 4))) return 'Partial'
  return `Jan–${new Date(`${dataAsOf}T00:00:00Z`).toLocaleString('en-US', { month: 'short', timeZone: 'UTC' })}`
}

type AnnualRow = SevereAnalysis['annual'][number]

function change(first: number, last: number) {
  if (first === 0) return { direction: last === 0 ? 'flat' : 'up', phrase: last === 0 ? 'stayed the same' : `rose from 0 to ${integer.format(last)}` } as const
  const percent = Math.round(((last - first) / first) * 100)
  if (percent === 0) return { direction: 'flat', phrase: first === last ? 'stayed the same' : 'stayed about the same' } as const
  return { direction: percent > 0 ? 'up' : 'down', phrase: `${percent > 0 ? 'rose' : 'fell'} ${Math.abs(percent)}%` } as const
}

// Matches the Explorer: percentages compare three-year averages that do not overlap.
const PERIOD_YEARS = 3

const moved = (first: number, last: number) => first === last ? `stayed at ${integer.format(first)}` : `went from ${integer.format(first)} to ${integer.format(last)}`

export function trendFinding(annual: AnnualRow[]) {
  const complete = annual.filter((row) => !row.isPartial)
  const first = complete[0]
  const last = complete.at(-1)
  if (!first || !last || first === last) {
    return {
      heading: 'Choose two complete years to compare severe collisions with minor-crash records',
      note: 'Partial years are left out of the comparison.',
      damageFell: false,
    }
  }
  if (complete.length < PERIOD_YEARS * 2) {
    return {
      heading: `Severe collisions ${moved(modeTotal(first.severe), modeTotal(last.severe))} while minor-crash records ${moved(first.propertyDamageOnly, last.propertyDamageOnly)}`,
      note: `Compares ${first.year} with ${last.year}, the first and last complete years selected. Single years vary, so a percentage needs at least six complete years.`,
      damageFell: last.propertyDamageOnly < first.propertyDamageOnly,
    }
  }
  const [early, late] = [complete.slice(0, PERIOD_YEARS), complete.slice(-PERIOD_YEARS)]
  const average = (rows: AnnualRow[], value: (row: AnnualRow) => number) => rows.reduce((sum, row) => sum + value(row), 0) / rows.length
  const severeOf = (row: AnnualRow) => modeTotal(row.severe)
  const damageOf = (row: AnnualRow) => row.propertyDamageOnly
  const severe = change(average(early, severeOf), average(late, severeOf))
  const minor = change(average(early, damageOf), average(late, damageOf))
  const heading = severe.direction === 'flat' && minor.direction === 'flat'
    ? 'Severe collisions and minor-crash records both stayed about the same'
    : `Severe collisions ${severe.phrase} ${severe.direction === minor.direction ? 'and' : 'while'} minor-crash records ${minor.phrase}`
  return {
    heading,
    note: `Compares the yearly average for ${yearSpan(early.map((row) => row.year))} with ${yearSpan(late.map((row) => row.year))}.`,
    damageFell: average(late, damageOf) < average(early, damageOf),
  }
}
