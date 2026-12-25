import type { SevereAnalysis } from '../lib/contracts'
import { integer } from '../lib/format'
import { blockLabel, countFor, SHADE_STEPS, shadeStep, subjectFor, timeGrid, WEEKDAYS, whenFinding, type SevereMode } from '../lib/severeFindings'
import { SevereCard } from './SevereCard'
import styles from './SevereWhen.module.css'

export function SevereWhen({ data, mode, years, stale }: { data: SevereAnalysis; mode: SevereMode | null; years: string; stale: boolean }) {
  const grid = timeGrid(data.times, mode)
  const finding = whenFinding(grid, countFor(data.unknownHour, mode), mode)
  const subject = subjectFor(mode)
  return (
    <SevereCard
      busy={stale}
      heading={stale ? `Updating for ${years}…` : finding.heading}
      subline={`${subject} · ${years}`}
      note={<>
        <span className={styles.legend} aria-hidden="true">
          Fewer
          {Array.from({ length: SHADE_STEPS }, (_, step) => <i key={step} className={styles.swatch} data-step={step}/>)}
          More
        </span>
        {finding.note}
      </>}
    >
      <table className={styles.grid}>
        <caption className="sr-only">Severe collisions by time of day and weekday, {subject}, {years}</caption>
        <thead><tr><th scope="col"><span className="sr-only">Time of day</span></th>{WEEKDAYS.map((day) => <th key={day} scope="col">{day}</th>)}<th scope="col">Total</th></tr></thead>
        <tbody>{grid.rows.map((row) => <tr key={row.start}>
          <th scope="row">{blockLabel(row.start)}</th>
          {row.counts.map((count, day) => <td key={day} className={styles.cell} data-step={shadeStep(count, grid.max)}>{integer.format(count)}</td>)}
          <td className={styles.total}>{integer.format(row.total)}</td>
        </tr>)}</tbody>
      </table>
    </SevereCard>
  )
}
