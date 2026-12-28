import type { SevereAnalysis } from '../lib/contracts'
import { useDatasetMeta } from '../lib/dataset'
import { integer } from '../lib/format'
import { modeTotal, partialCoverage, trendFinding } from '../lib/severeFindings'
import { useWidth } from '../lib/useWidth'
import { SevereCard } from './SevereCard'
import styles from './SevereTrend.module.css'

const MIN_LABEL_SPACING = 40
// Closer than this, the last complete year's label runs into the partial year's.
const MIN_YEAR_SPACING = 20
const PAD = { top: 28, side: 28 }
const PLOT = { narrow: 84, wide: 200 }
const WIDE = 400
const AXIS = 28

type Point = { year: number; value: number; partial: boolean }

function MiniLine({ title, color, rows, showAxis, dataAsOf }: { title: string; color: string; rows: Point[]; showAxis: boolean; dataAsOf: string }) {
  const [ref, measured] = useWidth<HTMLDivElement>()
  const width = measured || 320
  const plot = width >= WIDE ? PLOT.wide : PLOT.narrow
  const hasPartial = rows.some((row) => row.partial)
  const right = hasPartial ? 64 : PAD.side
  const span = width - PAD.side - right
  const step = Math.max(1, Math.ceil(MIN_LABEL_SPACING / (rows.length > 1 ? span / (rows.length - 1) : span)))
  const crowded = hasPartial && rows.length > 1 && span / (rows.length - 1) < MIN_YEAR_SPACING
  const max = Math.max(1, ...rows.map((row) => row.value)) * 1.1
  const x = (index: number) => PAD.side + (rows.length > 1 ? (index / (rows.length - 1)) * span : span / 2)
  const y = (value: number) => PAD.top + plot - (value / max) * plot
  const complete = rows.filter((row) => !row.partial)
  const partial = rows.find((row) => row.partial)
  const lastComplete = complete.length - 1
  const labeled = (index: number) => index === 0 || index === lastComplete || (index % step === 0 && lastComplete - index >= step)
  const line = (indexes: number[]) => indexes.map((index, order) => `${order ? 'L' : 'M'}${x(index)} ${y(rows[index]!.value)}`).join('')
  return (
    <div className={styles.mini}>
      <h3>{title}</h3>
      <div ref={ref}>
        <svg width={width} height={PAD.top + plot + (showAxis ? AXIS : 8)} aria-hidden="true">
          <line x1={PAD.side / 2} x2={width - right / 2} y1={y(0)} y2={y(0)} stroke="var(--rule-strong)"/>
          {lastComplete > 0 && <path d={line(complete.map((_, index) => index))} fill="none" stroke={color} strokeWidth={2}/>}
          {partial && lastComplete >= 0 && <path d={line([lastComplete, rows.length - 1])} fill="none" stroke={color} strokeWidth={2} strokeDasharray="4 4"/>}
          {rows.map((row, index) => <g key={row.year}>
            {row.partial
              ? <circle cx={x(index)} cy={y(row.value)} r={4} fill="var(--surface)" stroke={color} strokeWidth={2}/>
              : <circle cx={x(index)} cy={y(row.value)} r={3} fill={color}/>}
            {row.partial
              ? <text x={x(index) + 10} y={y(row.value) - 12} fill="var(--ink)" fontSize={11} fontWeight={500}>{integer.format(row.value)}<tspan x={x(index) + 10} dy={13} fill="var(--ink-2)" fontWeight={400}>{partialCoverage(row.year, dataAsOf)}</tspan></text>
              : labeled(index) && <text x={x(index)} y={y(row.value) - 10} textAnchor="middle" fill="var(--ink)" fontSize={11} fontWeight={500}>{integer.format(row.value)}</text>}
            {showAxis && (row.partial || (labeled(index) && !(crowded && index === lastComplete))) && <text x={row.partial && step > 1 ? x(index) - 4 : x(index)} y={PAD.top + plot + 20} textAnchor={row.partial && step > 1 ? 'start' : 'middle'} fill="var(--ink-2)" fontSize={12}>{row.year}</text>}
          </g>)}
        </svg>
      </div>
    </div>
  )
}

export function SevereTrend({ data, years, updating }: { data: SevereAnalysis; years: string; updating: string | false }) {
  const { dataAsOf } = useDatasetMeta()
  const finding = trendFinding(data.annual)
  const severe = data.annual.map((row) => ({ year: row.year, partial: row.isPartial, value: modeTotal(row.severe) }))
  const damage = data.annual.map((row) => ({ year: row.year, partial: row.isPartial, value: row.propertyDamageOnly }))
  const partial = data.annual.find((row) => row.isPartial)
  const describe = (name: string, rows: Point[]) => `${name}: ${rows.map((row) => `${row.year} ${integer.format(row.value)}${row.partial ? ' (partial)' : ''}`).join(', ')}`
  return (
    <SevereCard
      updating={updating}
      heading={finding.heading}
      subline={`All modes · ${years}`}
      note={<>{finding.note}{finding.damageFell && ' Average severity rises when fewer minor crashes are recorded, but the records alone do not explain why there are fewer.'}{partial && ` ${partial.year} is partial (${partialCoverage(partial.year, dataAsOf)}), so it is dashed in the chart and left out of the comparison.`}</>}
      table={<table>
        <caption>Serious or fatal and property damage only collisions per year</caption>
        <thead><tr><th scope="col">Year</th><th scope="col">Serious or fatal</th><th scope="col">Property damage only</th><th scope="col">Coverage</th></tr></thead>
        <tbody>{data.annual.map((row) => <tr key={row.year}>
          <th scope="row">{row.year}</th><td>{integer.format(modeTotal(row.severe))}</td><td>{integer.format(row.propertyDamageOnly)}</td>
          <td>{row.isPartial ? `Partial, ${partialCoverage(row.year, dataAsOf)}` : 'Complete'}</td>
        </tr>)}</tbody>
      </table>}
    >
      <div className={styles.charts} role="img" aria-label={`Two line charts per year, each from zero. ${describe('Serious or fatal', severe)}. ${describe('Property damage only', damage)}.`}>
        <MiniLine title="Serious injury or fatal" color="var(--ink)" rows={severe} showAxis={false} dataAsOf={dataAsOf}/>
        <MiniLine title="Property damage only" color="var(--ink-3)" rows={damage} showAxis dataAsOf={dataAsOf}/>
      </div>
    </SevereCard>
  )
}
