import { lazy, Suspense, useState } from 'react'
import type { SevereAnalysis } from '../lib/contracts'
import { integer } from '../lib/format'
import { countFor, subjectFor, type SevereMode } from '../lib/severeFindings'
import { perMileExplanation, rankStreets, sortStreets, STAND_APART_MIN, streetFinding, type StreetSort } from '../lib/severeStreets'
import { SevereCard } from './SevereCard'
import styles from './SevereStreets.module.css'

const MapNotLoaded = () => <p className={styles.unavailable} role="note">The map could not load. The ranked table lists the same streets.</p>

const SevereStreetMap = lazy(() => import('./SevereStreetMap').then((module) => ({ default: module.SevereStreetMap }), () => ({ default: MapNotLoaded })))

export function SevereStreets({ data, mode, years, updating }: { data: SevereAnalysis; mode: SevereMode | null; years: string; updating: string | false }) {
  const subject = subjectFor(mode)
  const rows = rankStreets(data.corridors, mode)
  const finding = streetFinding(rows, countFor(data.severe, mode), mode)
  const max = rows[0]?.count ?? 0
  const [sort, setSort] = useState<StreetSort>('count')
  const sortHeader = (by: StreetSort, label: string, period?: string) => <th scope="col" aria-sort={sort === by ? 'descending' : undefined}>
    <button type="button" className={styles.sort} aria-label={`Sort by ${label.toLowerCase()}`} onClick={() => setSort(by)}><span>{label}{sort === by && <span aria-hidden="true"> ↓</span>}</span>{period && <small>{period}</small>}</button>
  </th>
  return (
    <SevereCard
      wide
      updating={updating}
      heading={finding.heading}
      subline={`${subject} · ${years}`}
      note={<>{max > 0 && max < STAND_APART_MIN && 'Counts this small can change the order from year to year. '}At intersections, SDOT assigns the collision to one of the crossing streets. The High Injury Network is context, not proof. It is likely built from crash records too. Street names, street miles and the High Injury Network are from SDOT. Street miles count a divided street once. The table lists the {rows.length < 15 ? 'streets' : '15 streets'} with the most severe collisions, and sorting only reorders them. Per-mile figures are totals for {years}. {perMileExplanation}</>}
    >
      <div className={styles.layout}>
        <div className={styles.mapColumn}>
          <Suspense fallback={<div className={styles.fallback}/>}><SevereStreetMap points={data.points} mode={mode}/></Suspense>
        </div>
        <div className={styles.ranking}>
          {rows.length === 0
            ? <p className={styles.none}>No severe collisions in this selection were matched to a named street.</p>
            : <>
              {!mode && <div className={styles.legend} aria-hidden="true">
                <span><i className={styles.walkSwatch}/>Walking or biking</span>
                <span><i className={styles.motorSwatch}/>Motor vehicle only</span>
              </div>}
              <table className={styles.table}>
                <caption className="sr-only">Streets with the most severe collisions, {subject}, {years}</caption>
                <colgroup><col className={styles.colStreet}/><col/><col className={styles.colNumber}/><col className={styles.colNumber}/><col className={styles.colNumber}/></colgroup>
                <thead><tr>
                  <th scope="col">Street</th>
                  <th scope="col"><span className="sr-only">{mode ? 'Bar of severe collisions' : 'Bar of severe collisions by mode'}</span></th>
                  {sortHeader('count', 'Severe')}<th scope="col">Miles</th>{sortHeader('perMile', 'Per mile', years)}
                </tr></thead>
                <tbody>{sortStreets(rows, sort).map((row) => <tr key={row.name}>
                  <th scope="row">{row.label}</th>
                  <td aria-hidden={mode ? true : undefined}>
                    <div className={styles.track}>
                      {mode
                        ? <i className={`${styles.fill} ${styles.walk}`} style={{ transform: `scaleX(${row.count / max})` }}/>
                        : <>
                          <i className={`${styles.fill} ${styles.walk}`} style={{ transform: `scaleX(${row.walkingOrBiking / max})` }}/>
                          <i className={`${styles.fill} ${styles.motor}`} style={{ left: `${(row.walkingOrBiking / max) * 100}%`, transform: `scaleX(${row.motor / max})` }}/>
                        </>}
                    </div>
                    {!mode && <span className="sr-only">{row.walkingOrBiking} walking or biking, {row.motor} motor vehicle only</span>}
                  </td>
                  <td>{integer.format(row.count)}</td>
                  <td>{row.miles.toFixed(1)}</td>
                  <td>{row.perMile === null ? <><span aria-hidden="true">—</span><span className="sr-only">Not calculated</span></> : row.perMile.toFixed(1)}</td>
                </tr>)}</tbody>
              </table>
            </>}
        </div>
      </div>
    </SevereCard>
  )
}
