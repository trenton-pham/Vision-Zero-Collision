import type { SevereAnalysis } from '../lib/contracts'
import { integer } from '../lib/format'
import { formatShare, subjectFor, type SevereMode } from '../lib/severeFindings'
import { typeFinding, typeRows, unmatchedNote } from '../lib/severeStreets'
import { PairedBars } from './PairedBars'
import { SevereCard } from './SevereCard'
import styles from './SevereStreetType.module.css'

export function SevereStreetType({ data, mode, years, updating }: { data: SevereAnalysis; mode: SevereMode | null; years: string; updating: string | false }) {
  const subject = subjectFor(mode)
  const { rows, matched } = typeRows(data.streetTypes, mode)
  const speeds = typeRows(data.speedLimits, mode).rows
  const finding = typeFinding(rows, matched, mode)
  const summary = rows.map((row) => `${row.label}, ${formatShare(row.mileShare)} of street miles and ${formatShare(row.severeShare)} of severe collisions`).join('. ')
  return (
    <SevereCard
      updating={updating}
      heading={finding.heading}
      subline={`${subject} · ${years}`}
      note={<>This shows where severe collisions concentrate, not risk per trip. Busy streets carry more people. A speed limit with few street miles can have a high per-mile figure. Per-mile figures are totals for {years}. Shares of severe collisions use the {integer.format(matched)} collisions matched to a street. {unmatchedNote(data.unmatchedStreet, mode)}</>}
      table={<table>
        <caption>Street miles and severe collisions by street type, {subject}, {years}</caption>
        <thead><tr><th scope="col">Street type</th><th scope="col">Street miles</th><th scope="col">Share of miles</th><th scope="col">Severe collisions</th><th scope="col">Share of severe</th></tr></thead>
        <tbody>{rows.map((row) => <tr key={row.key}>
          <th scope="row">{row.label}</th>
          <td>{integer.format(Math.round(row.miles))}</td><td>{formatShare(row.mileShare)}</td>
          <td>{integer.format(row.count)}</td><td>{formatShare(row.severeShare)}</td>
        </tr>)}</tbody>
      </table>}
    >
      <PairedBars
        key={data.selectedYears.join()}
        rows={rows.map((row) => ({ key: row.key, name: row.label, values: [row.mileShare, row.severeShare] }))}
        series={[{ label: 'Share of street miles', tone: 'comparison' }, { label: 'Share of severe collisions', tone: 'severe' }]}
        description={`Share of street miles and of severe collisions by street type. ${summary}.`}
      />
      <table className={styles.speed}>
        <caption className="sr-only">Street miles and severe collisions by posted speed limit, {subject}, {years}</caption>
        <thead><tr><th scope="col">Posted speed limit</th><th scope="col">Street miles</th><th scope="col">Severe</th><th scope="col">Per mile<small>{years}</small></th></tr></thead>
        <tbody>{speeds.map((row) => <tr key={row.key}>
          <th scope="row">{row.label}</th>
          <td>{integer.format(Math.round(row.miles))}</td>
          <td>{integer.format(row.count)}</td>
          <td>{row.perMile === null ? <><span aria-hidden="true">—</span><span className="sr-only">Not calculated</span></> : row.perMile < 0.05 ? '<0.1' : row.perMile.toFixed(1)}</td>
        </tr>)}</tbody>
      </table>
    </SevereCard>
  )
}
