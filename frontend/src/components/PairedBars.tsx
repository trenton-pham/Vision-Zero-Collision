import { formatShare } from '../lib/severeFindings'
import styles from './PairedBars.module.css'

export type PairedRow = { key: string; name: string; values: number[] }
export type PairedSeries = { label: string; tone: 'comparison' | 'severe' | 'fatal' }

export function PairedBars({ rows, series, description }: { rows: PairedRow[]; series: PairedSeries[]; description: string }) {
  const axisMax = Math.max(...rows.flatMap((row) => row.values))
  return (
    <div role="img" aria-label={description}>
      <div className={styles.legend} aria-hidden="true">
        {series.map(({ label, tone }) => <span key={tone}><i className={styles[tone]}/>{label}</span>)}
      </div>
      <ul className={styles.pairs} aria-hidden="true">
        {rows.map((row) => <li key={row.key}>
          <span className={styles.name}>{row.name}</span>
          <div className={styles.rows}>
            {series.map(({ tone }, index) => {
              const value = row.values[index]!
              const ratio = axisMax ? value / axisMax : 0
              return <div key={tone} className={styles.track}>
                <i className={`${styles.fill} ${styles[tone]}`} style={tone === 'fatal' ? { width: `${ratio * 100}%` } : { transform: `scaleX(${ratio})` }}/>
                <span className={styles.end} style={{ transform: `translateX(${ratio * 100}%)` }}><b>{formatShare(value)}</b></span>
              </div>
            })}
          </div>
        </li>)}
      </ul>
    </div>
  )
}
