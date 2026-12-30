import { useEffect, useMemo, useRef } from 'react'
import type { ExpressionSpecification, GeoJSONSource, LngLatBoundsLike, MapMouseEvent } from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
import type { NeighborhoodFeatureCollection, NeighborhoodMetricSet } from '../lib/contracts'
import { MAP_METRICS, RAMP_STEPS, rampScale, sqrtRampStep, sqrtRampStepFloor, type MapMetric } from '../lib/mapMetrics'
import { geometryBounds, rampFill } from '../lib/mapStyle'
import { useMapLibre } from './useMapLibre'
import styles from './NeighborhoodMap.module.css'

const SOURCE = 'neighborhoods'

function metricNumber(metric: NeighborhoodMetricSet | undefined, key: MapMetric) {
  const value = metric?.[key]
  return typeof value === 'number' ? value : 0
}

export function NeighborhoodMap({
  collection,
  metrics,
  metricKey,
  selectedIds,
  pulseKey,
  geometryRevision,
  onResolve,
  busy,
  status,
}: {
  collection: NeighborhoodFeatureCollection
  metrics: NeighborhoodMetricSet[]
  metricKey: MapMetric
  selectedIds: string[]
  pulseKey: number
  geometryRevision: number
  onResolve: (lat: number, lng: number) => void
  busy: boolean
  status: string | null
}) {
  const cityBounds = useMemo(() => geometryBounds(collection.features.map((feature) => feature.geometry)) ?? undefined, [collection])
  const { containerRef, map, failed, idle, tokens } = useMapLibre('Interactive Seattle neighborhood collision map', cityBounds)
  const byId = useMemo(() => new Map(metrics.map((metric) => [metric.id, metric])), [metrics])
  const maximum = Math.max(0, ...metrics.map((metric) => metricNumber(metric, metricKey)))
  const colors = rampScale(metricKey) === 'severity' ? tokens.ramp : tokens.countRamp
  const resolveRef = useRef(onResolve)
  resolveRef.current = onResolve

  useEffect(() => {
    if (!map) return
    map.addSource(SOURCE, { type: 'geojson', data: collection, promoteId: 'id' })
    map.addLayer({ id: 'neighborhood-fill', type: 'fill', source: SOURCE, paint: { 'fill-opacity': 0.92 } }, 'place-label')
    map.addLayer({ id: 'neighborhood-edge', type: 'line', source: SOURCE, paint: { 'line-width': 0.8 } }, 'place-label')
    const selected: ExpressionSpecification = ['case', ['boolean', ['feature-state', 'selected'], false], 1, 0]
    map.addLayer({ id: 'neighborhood-selected-casing', type: 'line', source: SOURCE, layout: { 'line-join': 'round' }, paint: { 'line-width': 8, 'line-opacity': selected } })
    map.addLayer({ id: 'neighborhood-selected', type: 'line', source: SOURCE, layout: { 'line-join': 'round' }, paint: { 'line-width': 3.5, 'line-opacity': selected } })
    const click = ({ lngLat, originalEvent }: MapMouseEvent) => {
      // A double-click zooms and fires two clicks; the second would undo the selection.
      if (originalEvent.detail < 2) resolveRef.current(lngLat.lat, lngLat.lng)
    }
    map.on('click', click)
    return () => { map.off('click', click) }
  }, [map])

  useEffect(() => {
    if (!map) return
    map.setPaintProperty('neighborhood-edge', 'line-color', tokens.paper)
    map.setPaintProperty('neighborhood-selected-casing', 'line-color', tokens.paper)
    map.setPaintProperty('neighborhood-selected', 'line-color', tokens.accent)
  }, [map, tokens])

  useEffect(() => {
    map?.setPaintProperty('neighborhood-fill', 'fill-color', rampFill(colors))
  }, [map, colors])

  useEffect(() => {
    if (!map) return
    map.getSource<GeoJSONSource>(SOURCE)?.setData(collection)
  }, [map, collection, geometryRevision])

  useEffect(() => {
    if (!map) return
    for (const feature of collection.features) {
      const id = feature.properties.id
      map.setFeatureState({ source: SOURCE, id }, { step: sqrtRampStep(metricNumber(byId.get(id), metricKey), maximum), selected: selectedIds.includes(id) })
    }
  }, [map, collection, geometryRevision, byId, metricKey, maximum, selectedIds])

  function fit(bounds: LngLatBoundsLike | null | undefined, maxZoom: number, animate: boolean) {
    if (map && bounds) map.fitBounds(bounds, { padding: 24, maxZoom, animate })
  }

  useEffect(() => {
    const features = collection.features.filter((item) => selectedIds.includes(item.properties.id))
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    if (features.length) fit(geometryBounds(features.map((feature) => feature.geometry)), 14, !reduceMotion)
    else fit(cityBounds, 11, false)
  }, [map, collection, cityBounds, pulseKey, selectedIds])

  return (
    <div className={styles.frame} aria-busy={busy || (!failed && !idle)}>
      {failed
        ? <p className={styles.unavailable} role="note">This browser cannot show the map. Use the search to pick neighborhoods.</p>
        : <div ref={containerRef} className={styles.map}/>}
      {!failed && <button className={styles.reset} type="button" onClick={() => fit(cityBounds, 11, false)}>Reset map</button>}
      <div className={styles.legend} role="img" aria-label={`Neighborhood map scale from 0 to ${maximum.toLocaleString()}, in ${RAMP_STEPS} steps`}>
        <strong>{MAP_METRICS.find(([value]) => value === metricKey)?.[1]}</strong>
        <ol aria-hidden="true">{colors.map((color, step) => <li key={step} style={{ background: color }} title={`${sqrtRampStepFloor(step, maximum).toLocaleString()}+`}/>)}</ol>
        <span>0</span>
        <span>{maximum.toLocaleString()} (highest)</span>
      </div>
      {!failed && status && <div className={styles.status}>{status}</div>}
    </div>
  )
}
