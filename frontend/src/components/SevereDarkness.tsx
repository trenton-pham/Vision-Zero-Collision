import type { CSSProperties } from 'react'
import type { SevereAnalysis } from '../lib/contracts'
import { useDatasetMeta } from '../lib/dataset'
import { integer, yearSpan } from '../lib/format'
import { subjectFor, type SevereMode } from '../lib/severeFindings'
import { lightFinding, lightMonths, MONTH_NAMES, monthAbbreviation, partialMonthsLine } from '../lib/severeLight'
import { SevereCard } from './SevereCard'
import styles from './SevereDarkness.module.css'

export function SevereDarkness({ data, mode, years, stale }: { data: SevereAnalysis; mode: SevereMode | null; years: string; stale: boolean }) {
  const { dataAsOf } = useDatasetMeta()
  const subject = subjectFor(mode)
  const updating = stale && `Updating for ${years}…`
  if (data.monthYears.length === 0) {
    const partial = data.annual.find((row) => row.isPartial)
    return <SevereCard updating={updating} heading="No complete year selected" subline={partial ? partialMonthsLine(partial.year, dataAsOf) : 'Add a complete year to see darkness by month.'}>{null}</SevereCard>
  }
  const rows = lightMonths(data.months, mode)
  const finding = lightFinding(rows, mode)
  const monthYears = yearSpan(data.monthYears)
  const max = Math.max(1, ...rows.map((row) => row.known + row.unknown))
  const percent = (share: number | null) => share === null ? '—' : `${Math.round(share * 100)}%`
  const description = `Severe collisions by month and light condition, ${monthYears}. ${rows.map((row) => `${MONTH_NAMES[row.month - 1]}: ${row.darkShare === null ? 'too few to give a share' : `${percent(row.darkShare)} after dark`}`).join('. ')}.`
  return (
    <SevereCard
      updating={updating}
      heading={finding.heading}
      subline={`${subject} · ${monthYears}`}
      note={finding.note}
      table={<table>
        <caption>Severe collisions by month and light condition, {subject}, {monthYears}</caption>
        <thead><tr><th scope="col">Month</th><th scope="col">After dark</th><th scope="col">Dawn or dusk</th><th scope="col">Daylight</th><th scope="col">Unknown light</th><th scope="col">After dark share of known</th></tr></thead>
        <tbody>{rows.map((row) => <tr key={row.month}>
          <th scope="row">{MONTH_NAMES[row.month - 1]}</th>
          <td>{integer.format(row.dark)}</td><td>{integer.format(row.twilight)}</td><td>{integer.format(row.daylight)}</td><td>{integer.format(row.unknown)}</td>
          <td>{percent(row.darkShare)}</td>
        </tr>)}</tbody>
      </table>}
    >
      <div className={styles.chart} role="img" aria-label={description}>
        <div className={styles.legend} aria-hidden="true">
          <span><i className={styles.dark}/>After dark</span>
          <span><i className={styles.twilight}/>Dawn or dusk</span>
          <span><i className={styles.daylight}/>Daylight</span>
          <span><i className={styles.unknown}/>Unknown light</span>
        </div>
        <div className={styles.plot} aria-hidden="true">
          {rows.map((row) => <div key={row.month} className={styles.column} data-emphasis={finding.highlight.includes(row.month) ? '' : undefined}>
            <div className={styles.stack} style={{ '--ratio': (row.known + row.unknown) / max } as CSSProperties}>
              {([['dark', row.dark], ['twilight', row.twilight], ['daylight', row.daylight], ['unknown', row.unknown]] as const)
                .filter(([, count]) => count > 0)
                .map(([key, count]) => <i key={key} className={`${styles.segment} ${styles[key]}`} style={{ flex: `${count} 1 0` }}/>)}
            </div>
          </div>)}
        </div>
        <div className={styles.axis} aria-hidden="true">
          {rows.map((row) => <span key={row.month} data-emphasis={finding.highlight.includes(row.month) ? '' : undefined}>{monthAbbreviation(row.month)}</span>)}
        </div>
        <div className={styles.axis} aria-hidden="true">
          {rows.map((row) => <span key={row.month} data-emphasis={finding.highlight.includes(row.month) ? '' : undefined}>{percent(row.darkShare)}</span>)}
        </div>
        <p className={styles.shareLabel} aria-hidden="true">Share after dark, by month</p>
      </div>
    </SevereCard>
  )
}
