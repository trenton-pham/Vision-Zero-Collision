import { useEffect, useId, useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import type { GeoJSONSource } from 'maplibre-gl'
import type { FeatureCollection } from 'geojson'
import 'maplibre-gl/dist/maplibre-gl.css'
import { highInjuryNetworkQuery } from '../lib/api'
import type { SevereAnalysis } from '../lib/contracts'
import { useRelease } from '../lib/dataset'
import type { SevereMode } from '../lib/severeFindings'
import { useMapLibre } from './useMapLibre'
import styles from './SevereStreetMap.module.css'

// Matches --dur-fade; MapLibre cannot read CSS variables.
const NETWORK_FADE_MS = 150
const empty: FeatureCollection = { type: 'FeatureCollection', features: [] }

export function SevereStreetMap({ points, mode }: { points: SevereAnalysis['points']; mode: SevereMode | null }) {
  const { release } = useRelease()
  const network = useQuery(highInjuryNetworkQuery(release)).data ?? null
  const [showNetwork, setShowNetwork] = useState(true)
  const checkboxId = useId()
  const { containerRef, map, failed, idle, tokens } = useMapLibre('Map of severe collisions')

  const collisions = useMemo<FeatureCollection>(() => ({
    type: 'FeatureCollection',
    features: points.filter((point) => !mode || point.mode === mode).map(({ lat, lng }) => ({ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: [lng, lat] } })),
  }), [points, mode])

  useEffect(() => {
    if (!map) return
    map.addSource('network', { type: 'geojson', data: empty })
    map.addSource('collisions', { type: 'geojson', data: empty })
    map.addLayer({ id: 'network', type: 'line', source: 'network', layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-width': 5 } }, 'place-label')
    map.addLayer({ id: 'collisions', type: 'circle', source: 'collisions', paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 10, 1.75, 13, 4, 16, 6], 'circle-stroke-width': ['interpolate', ['linear'], ['zoom'], 10, .5, 13, 1] } }, 'place-label')
  }, [map])

  useEffect(() => {
    if (!map) return
    // Paler roads keep the gray network line easy to follow.
    map.setPaintProperty('road-major', 'line-color', tokens.rule)
    map.setPaintProperty('network', 'line-color', tokens.network)
    map.setPaintProperty('collisions', 'circle-color', tokens.ink)
    map.setPaintProperty('collisions', 'circle-stroke-color', tokens.surface)
  }, [map, tokens])

  useEffect(() => { map?.getSource<GeoJSONSource>('collisions')?.setData(collisions) }, [map, collisions])
  useEffect(() => { map?.getSource<GeoJSONSource>('network')?.setData((network as FeatureCollection | null) ?? empty) }, [map, network])
  useEffect(() => {
    const duration = matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : NETWORK_FADE_MS
    map?.setPaintProperty('network', 'line-opacity-transition', { duration, delay: 0 })
    map?.setPaintProperty('network', 'line-opacity', showNetwork ? 1 : 0)
  }, [map, showNetwork])

  return (
    <>
      <div className={styles.frame} aria-busy={!failed && !idle}>
        {failed
          ? <p className={styles.unavailable} role="note">This browser cannot show the map. The table still ranks the streets.</p>
          : <div ref={containerRef} className={styles.map}/>}
      </div>
      {!failed && <div className={styles.footer}>
        <div className={styles.legend}>
          <span><i className={styles.dot} style={{ background: tokens.ink, borderColor: tokens.surface }}/>Severe collision</span>
          {network && <span><i className={styles.line} style={{ background: tokens.network }}/>High Injury Network 2026</span>}
        </div>
        {network && <label className={styles.toggle} htmlFor={checkboxId}>
          <input id={checkboxId} type="checkbox" checked={showNetwork} onChange={(event) => setShowNetwork(event.target.checked)}/>
          Show High Injury Network
        </label>}
      </div>}
    </>
  )
}
