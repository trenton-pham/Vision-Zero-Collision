import { useId, type ReactNode } from 'react'
import styles from './SevereCard.module.css'

type Props = {
  heading: string
  subline: string
  note?: ReactNode
  table?: ReactNode
  wide?: boolean
  busy?: boolean
  children: ReactNode
}

export function SevereCard({ heading, subline, note, table, wide = false, busy = false, children }: Props) {
  const headingId = useId()
  return (
    <section className={`${styles.card} ${wide ? styles.wide : ''}`} aria-labelledby={headingId} aria-busy={busy}>
      <h2 id={headingId} className={styles.heading}>{heading}</h2>
      <p className={styles.subline}>{subline}</p>
      <div className={styles.body}>{children}</div>
      {note && <p className={styles.note}>{note}</p>}
      {table && <details className={styles.disclosure}><summary>Show data table</summary><div className={styles.tables}>{table}</div></details>}
    </section>
  )
}
