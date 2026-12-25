import { formatShare } from '../lib/severeFindings'
import styles from './PairedBars.module.css'

export type PairedRow = { key: string; name: string; first: number; second: number }

export function PairedBars({ rows, firstLabel, secondLabel, description }: { rows: PairedRow[]; firstLabel: string; secondLabel: string; description: string }) {
  const axisMax = Math.max(...rows.flatMap((row) => [row.first, row.second]))
  return (
    <div role="img" aria-label={description}>
      <div className={styles.legend} aria-hidden="true">
        <span><i className={styles.firstSwatch}/>{firstLabel}</span>
        <span><i className={styles.secondSwatch}/>{secondLabel}</span>
      </div>
      <ul className={styles.pairs} aria-hidden="true">
        {rows.map((row) => <li key={row.key}>
          <span className={styles.name}>{row.name}</span>
          <div className={styles.rows}>
            {[[row.first, styles.first], [row.second, styles.second]].map(([value, className]) => {
              const ratio = axisMax ? Number(value) / axisMax : 0
              return <div key={String(className)} className={styles.track}>
                <i className={`${styles.fill} ${className}`} style={{ transform: `scaleX(${ratio})` }}/>
                <span className={styles.end} style={{ transform: `translateX(${ratio * 100}%)` }}><b>{formatShare(Number(value))}</b></span>
              </div>
            })}
          </div>
        </li>)}
      </ul>
    </div>
  )
}
