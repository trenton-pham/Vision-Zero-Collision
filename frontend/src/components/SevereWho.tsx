import type { SevereAnalysis } from '../lib/contracts'
import { useDatasetMeta } from '../lib/dataset'
import { integer } from '../lib/format'
import { useWidth } from '../lib/useWidth'
import { formatShare, modeSubject, modeTotal, partialCoverage, SEVERE_MODES, share, whoHeading, type SevereMode } from '../lib/severeFindings'
import { SevereCard } from './SevereCard'
import styles from './SevereWho.module.css'

const MIN_LABEL_SPACING = 30
// A three-digit count needs this much bar. Narrower bars label only the peak and the last year.
const MIN_VALUE_WIDTH = 24

type Annual = SevereAnalysis['annual']

function SmallMultiple({ mode, annual, max, dataAsOf }: { mode: SevereMode; annual: Annual; max: number; dataAsOf: string }) {
  const [ref, width] = useWidth<HTMLDivElement>()
  const count = annual.length
  const step = width > 0 ? Math.max(1, Math.ceil(MIN_LABEL_SPACING / (width / count))) : 1
  const labeled = (index: number) => (count - 1 - index) % step === 0
  const last = count - 1
  const peak = annual.reduce((best, row, index) => row.severe[mode] > annual[best]!.severe[mode] ? index : best, 0)
  const narrow = width > 0 && width / count < MIN_VALUE_WIDTH
  const valued = (index: number) => !narrow || index === last || (index === peak && peak < last - 1)
  const partial = annual.find((row) => row.isPartial)
  return (
    <div className={styles.multiple}>
      <h3>{modeSubject[mode]}</h3>
      <div ref={ref} className={styles.plot}>
        {annual.map((row, index) => (
          <div key={row.year} className={styles.column}>
            <span className={styles.value} data-hidden={valued(index) ? undefined : ''} data-overhang={narrow && index === last ? '' : undefined}>{integer.format(row.severe[mode])}</span>
            <i className={styles.bar} data-partial={row.isPartial ? '' : undefined} style={{ height: `${max ? (row.severe[mode] / max) * 100 : 0}%` }}/>
          </div>
        ))}
      </div>
      <div className={styles.axis}>
        {annual.map((row, index) => <span key={row.year} data-hidden={labeled(index) ? undefined : ''}>&rsquo;{String(row.year).slice(2)}</span>)}
      </div>
      {partial && <span className={styles.coverage}>{partialCoverage(partial.year, dataAsOf)}</span>}
    </div>
  )
}

export function SevereWho({ data, years, stale }: { data: SevereAnalysis; years: string; stale: boolean }) {
  const { dataAsOf } = useDatasetMeta()
  const allTotal = modeTotal(data.collisions)
  const severeTotal = modeTotal(data.severe)
  const axisMax = Math.max(...SEVERE_MODES.flatMap((mode) => [share(data.collisions[mode], allTotal), share(data.severe[mode], severeTotal)]))
  const yMax = Math.max(...data.annual.flatMap((row) => SEVERE_MODES.map((mode) => row.severe[mode])))
  const partial = data.annual.find((row) => row.isPartial)
  const summary = SEVERE_MODES.map((mode) => `${modeSubject[mode]}, ${formatShare(share(data.collisions[mode], allTotal))} of all collisions and ${formatShare(share(data.severe[mode], severeTotal))} of severe ones`).join('. ')
  return (
    <SevereCard
      wide
      updating={stale && `Updating for ${years}…`}
      heading={whoHeading(data.collisions, data.severe)}
      subline={`All modes · ${years}`}
      note={<>Severe means the worst recorded outcome is a serious injury or a death. Each collision has one mode: walking if a pedestrian was involved, otherwise biking, otherwise motor vehicle only. Police reports undercount walking and biking injuries.{partial && ` The hollow dashed bar is ${partial.year}, a partial year (${partialCoverage(partial.year, dataAsOf)}).`}</>}
      table={<>
        <table>
          <caption>Share of collisions and severe collisions by mode, {years}</caption>
          <thead><tr><th scope="col">Mode</th><th scope="col">All collisions</th><th scope="col">Share of all</th><th scope="col">Severe collisions</th><th scope="col">Share of severe</th></tr></thead>
          <tbody>{SEVERE_MODES.map((mode) => <tr key={mode}>
            <th scope="row">{modeSubject[mode]}</th>
            <td>{integer.format(data.collisions[mode])}</td><td>{formatShare(share(data.collisions[mode], allTotal))}</td>
            <td>{integer.format(data.severe[mode])}</td><td>{formatShare(share(data.severe[mode], severeTotal))}</td>
          </tr>)}</tbody>
        </table>
        <table>
          <caption>Severe collisions per year by mode</caption>
          <thead><tr><th scope="col">Year</th><th scope="col">Walking</th><th scope="col">Biking</th><th scope="col">Motor vehicle only</th><th scope="col">Coverage</th></tr></thead>
          <tbody>{data.annual.map((row) => <tr key={row.year}>
            <th scope="row">{row.year}</th>
            {SEVERE_MODES.map((mode) => <td key={mode}>{integer.format(row.severe[mode])}</td>)}
            <td>{row.isPartial ? `Partial, ${partialCoverage(row.year, dataAsOf)}` : 'Complete'}</td>
          </tr>)}</tbody>
        </table>
      </>}
    >
      <div className={styles.layout}>
        <div role="img" aria-label={`Share of all collisions and of severe collisions by mode. ${summary}.`}>
          <div className={styles.legend} aria-hidden="true">
            <span><i className={styles.allSwatch}/>Share of all collisions</span>
            <span><i className={styles.severeSwatch}/>Share of severe collisions</span>
          </div>
          <ul className={styles.pairs} aria-hidden="true">
            {SEVERE_MODES.map((mode) => {
              const all = share(data.collisions[mode], allTotal)
              const severe = share(data.severe[mode], severeTotal)
              return <li key={mode}>
                <span className={styles.modeName}>{modeSubject[mode]}</span>
                <div className={styles.rows}>
                  {[[all, styles.all], [severe, styles.severe]].map(([value, className]) => {
                    const ratio = axisMax ? Number(value) / axisMax : 0
                    return <div key={String(className)} className={styles.track}>
                      <i className={`${styles.fill} ${className}`} style={{ transform: `scaleX(${ratio})` }}/>
                      <b className={styles.end} style={{ left: `${ratio * 100}%` }}>{formatShare(Number(value))}</b>
                    </div>
                  })}
                </div>
              </li>
            })}
          </ul>
        </div>
        <div className={styles.multiples} data-dense={data.annual.length > 6 ? '' : undefined} role="img" aria-label={`Severe collisions per year, ${years}. ${SEVERE_MODES.map((mode) => `${modeSubject[mode]}: ${data.annual.map((row) => `${row.year} ${row.severe[mode]}${row.isPartial ? ' (partial)' : ''}`).join(', ')}`).join('. ')}.`}>
          {SEVERE_MODES.map((mode) => <SmallMultiple key={mode} mode={mode} annual={data.annual} max={yMax} dataAsOf={dataAsOf}/>)}
        </div>
      </div>
    </SevereCard>
  )
}
