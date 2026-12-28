import { useId, type ReactNode } from 'react'
import styles from './SevereCard.module.css'

type Props = {
  heading: string
  updating?: string | false
  subline: string
  note?: ReactNode
  table?: ReactNode
  wide?: boolean
  children: ReactNode
}

export function SevereCard({ heading, updating = false, subline, note, table, wide = false, children }: Props) {
  const headingId = useId()
  return (
    <section className={`${styles.card} ${wide ? styles.wide : ''}`} aria-labelledby={headingId} aria-busy={Boolean(updating)}>
      <h2 id={headingId} className={styles.heading}>{updating ? <><span className={styles.held}>{heading}</span><span>{updating}</span></> : heading}</h2>
      <p className={styles.subline}>{subline}</p>
      <div className={styles.body}>{children}</div>
      {note && <p className={styles.note}>{note}</p>}
      {table && <details className={styles.disclosure}><summary>Show data table</summary><div className={styles.tables} role="group" aria-label="Data table" tabIndex={0}>{table}</div></details>}
    </section>
  )
}
