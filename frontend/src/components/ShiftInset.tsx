import { useMemo } from 'react'
import type { DowntownComparisonResponse, KdeResponse, SpatialShiftResponse } from '../lib/contracts'
import { inkFlow, inkStroke } from '../lib/inkFlow'

const WIDTH = 150
const HEIGHT = 200
const MARGIN = 14
const LNG_SCALE = Math.cos(47.61 * Math.PI / 180)
const project = ([lng, lat]: [number, number]): [number, number] => [lng * LNG_SCALE * 1000, -lat * 1000]
const path = (points: [number, number][]) => `M${points.map((point) => point.map((value) => value.toFixed(2)).join(' ')).join('L')}`

export function ShiftInset({ shift, bbox, kde, className }: {
  shift: Extract<SpatialShiftResponse, { status: 'available' }>
  bbox: DowntownComparisonResponse['bbox']
  kde: KdeResponse | undefined
  className?: string
}) {
  const contours = useMemo(() => (kde ? inkFlow(kde).levels : []).map(({ fraction, rings }) => ({
    ...inkStroke(fraction), d: rings.flat().map((ring) => path(ring.map(project))).join(''),
  })), [kde])
  const before = project([shift.before.centroidLng, shift.before.centroidLat])
  const after = project([shift.after.centroidLng, shift.after.centroidLat])
  const corners = [[bbox.xMin, bbox.yMin], [bbox.xMax, bbox.yMin], [bbox.xMax, bbox.yMax], [bbox.xMin, bbox.yMax]].map(([lng = 0, lat = 0]) => project([lng, lat]))
  // Severity filters can put an average outside downtown, so the frame fits the points as well as the boundary.
  const xs = [...corners, before, after].map(([x]) => x)
  const ys = [...corners, before, after].map(([, y]) => y)
  const [left, right, top, bottom] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]
  const unit = Math.max((right - left) / (WIDTH - 2 * MARGIN), (bottom - top) / (HEIGHT - 2 * MARGIN))
  const viewBox = [(left + right - WIDTH * unit) / 2, (top + bottom - HEIGHT * unit) / 2, WIDTH * unit, HEIGHT * unit]
  const line = { fill: 'none', vectorEffect: 'non-scaling-stroke' } as const
  const boundary = `${path(corners)}Z`
  return (
    <svg className={className} viewBox={viewBox.join(' ')} width={WIDTH} height={HEIGHT} role="img" aria-label="Average collision location before and after the start of 2020, with the downtown boundary">
      {contours.map(({ d, width, opacity }, index) => <path key={index} {...line} d={d} stroke="var(--ink)" strokeWidth={width} strokeOpacity={opacity * .4}/>)}
      <path {...line} d={boundary} stroke="var(--surface)" strokeWidth={5}/>
      <path {...line} d={boundary} stroke="var(--ink)" strokeWidth={2} strokeDasharray="5 4"/>
      <path {...line} d={path([before, after])} stroke="var(--surface)" strokeWidth={6}/>
      <path {...line} d={path([before, after])} stroke="var(--ink)" strokeWidth={2}/>
      <circle cx={before[0]} cy={before[1]} r={4 * unit} fill="var(--surface)" stroke="var(--ink)" strokeWidth={2} vectorEffect="non-scaling-stroke"/>
      <circle cx={after[0]} cy={after[1]} r={5 * unit} fill="var(--ink)" stroke="var(--surface)" strokeWidth={1.5} vectorEffect="non-scaling-stroke"/>
    </svg>
  )
}
