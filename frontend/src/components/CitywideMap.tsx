import { useEffect, useMemo } from 'react'
import type { ExpressionSpecification, GeoJSONSource } from 'maplibre-gl'
import type { FeatureCollection } from 'geojson'
import 'maplibre-gl/dist/maplibre-gl.css'
import type { DowntownComparisonResponse, HeatmapResponse, KdeResponse } from '../lib/contracts'
import { integer } from '../lib/format'
import { inkFlow, inkStroke } from '../lib/inkFlow'
import { useMapLibre } from './useMapLibre'
import styles from './CitywideMap.module.css'

// The legend draws its circles from the same numbers as the map.
const CIRCLE = { radius: 2, radiusRange: 14, opacity: .12, opacityRange: .5 }
const empty: FeatureCollection = { type: 'FeatureCollection', features: [] }
const points = (rows: { lat: number; lng: number; value: number }[]): FeatureCollection => ({
  type: 'FeatureCollection',
  features: rows.map(({ lat, lng, value }) => ({ type: 'Feature', properties: { value }, geometry: { type: 'Point', coordinates: [lng, lat] } })),
})

export function CitywideMap({
  layer,
  heatmap,
  kde,
  downtown,
}: {
  layer: 'heatmap' | 'kde'
  heatmap?: HeatmapResponse
  kde?: KdeResponse
  downtown?: DowntownComparisonResponse
}) {
  const { containerRef, map, failed, idle, tokens } = useMapLibre('Citywide collision density map')
  const bbox = downtown?.bbox

  const data = useMemo(() => ({
    heatmap: heatmap ? points(heatmap.points.map((point) => ({ ...point, value: point.weight / Math.max(1, heatmap.maxWeight) }))) : empty,
    kde: kde ? { type: 'FeatureCollection', features: inkFlow(kde).levels.map((level, index, all) => ({ type: 'Feature', properties: { ...inkStroke(level.fraction), top: index === all.length - 1 }, geometry: { type: 'MultiPolygon', coordinates: level.rings } })) } as FeatureCollection : empty,
    downtown: bbox ? { type: 'FeatureCollection', features: [{ type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [[[bbox.xMin, bbox.yMin], [bbox.xMax, bbox.yMin], [bbox.xMax, bbox.yMax], [bbox.xMin, bbox.yMax], [bbox.xMin, bbox.yMin]]] } }] } as FeatureCollection : empty,
  }), [heatmap, kde, bbox])

  useEffect(() => {
    if (!map) return
    for (const id of ['heatmap', 'kde', 'downtown']) map.addSource(id, { type: 'geojson', data: empty })
    const value: ExpressionSpecification = ['get', 'value']
    map.addLayer({ id: 'heatmap', type: 'circle', source: 'heatmap', paint: { 'circle-radius': ['+', CIRCLE.radius, ['*', ['sqrt', value], CIRCLE.radiusRange]], 'circle-opacity': ['+', CIRCLE.opacity, ['*', value, CIRCLE.opacityRange]] } }, 'place-label')
    map.addLayer({ id: 'kde-drop', type: 'fill', source: 'kde', filter: ['==', ['get', 'top'], true], paint: { 'fill-opacity': 0.85 } }, 'place-label')
    map.addLayer({ id: 'kde', type: 'line', source: 'kde', layout: { 'line-join': 'round' }, paint: { 'line-width': ['*', ['get', 'width'], 1.6], 'line-opacity': ['get', 'opacity'] } }, 'place-label')
    map.addLayer({ id: 'downtown-casing', type: 'line', source: 'downtown', paint: { 'line-width': 5 } })
    map.addLayer({ id: 'downtown', type: 'line', source: 'downtown', paint: { 'line-width': 2, 'line-dasharray': [2.5, 2] } })
  }, [map])

  useEffect(() => {
    if (!map) return
    map.setPaintProperty('heatmap', 'circle-color', tokens.ink)
    map.setPaintProperty('kde', 'line-color', tokens.ink)
    map.setPaintProperty('kde-drop', 'fill-color', tokens.ink)
    map.setPaintProperty('downtown-casing', 'line-color', tokens.surface)
    map.setPaintProperty('downtown', 'line-color', tokens.ink)
  }, [map, tokens])

  useEffect(() => {
    if (!map) return
    for (const [id, collection] of Object.entries(data)) map.getSource<GeoJSONSource>(id)?.setData(collection)
  }, [map, data])

  useEffect(() => {
    if (!map) return
    map.setLayoutProperty('heatmap', 'visibility', layer === 'heatmap' ? 'visible' : 'none')
    for (const id of ['kde', 'kde-drop']) map.setLayoutProperty(id, 'visibility', layer === 'kde' ? 'visible' : 'none')
  }, [map, layer])

  const maxWeight = heatmap?.maxWeight ?? 0
  return (
    <>
      <div className={styles.frame} aria-busy={!failed && !idle}>
        {failed
          ? <p className={styles.unavailable} role="note">This browser cannot show the map. The figures and charts still work.</p>
          : <div ref={containerRef} className={styles.map}/>}
      </div>
      <div className={styles.legend}>
        {layer === 'kde' && <>
          <span><i className={styles.inkLow}/>Lower density</span>
          <span><i className={styles.inkHigh}/>Higher density</span>
        </>}
        {layer === 'heatmap' && [...new Set([1, maxWeight])].filter((weight) => weight <= maxWeight).map((weight) => {
          const value = weight / maxWeight
          const size = 2 * (CIRCLE.radius + CIRCLE.radiusRange * Math.sqrt(value))
          return <span key={weight}><i className={styles.circle} style={{ width: size, height: size, opacity: CIRCLE.opacity + CIRCLE.opacityRange * value }}/>{`${integer.format(weight)} ${weight === 1 ? 'collision' : 'collisions'}`}</span>
        })}
        {bbox && <span><i className={styles.outline}/>Downtown boundary</span>}
      </div>
    </>
  )
}
