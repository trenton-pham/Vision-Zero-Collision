import pointInPolygon from 'point-in-polygon-hao'
import type { NeighborhoodFeatureCollection } from './contracts'

export type Geometry = NeighborhoodFeatureCollection['features'][number]['geometry']

export function contains(point: number[], geometry: Geometry) {
  const polygons = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates
  let boundary = false
  for (const polygon of polygons) {
    const result = pointInPolygon(point, polygon)
    if (result === true) return true
    if (result === 0) boundary = true
  }
  return boundary ? 0 : false
}

// Null means "ask the resolver": the point is on an edge or outside every polygon. ID order matches its tie-break.
export function containingNeighborhood({ features }: Pick<NeighborhoodFeatureCollection, 'features'>, lat: number, lng: number) {
  return features.filter(({ geometry }) => contains([lng, lat], geometry) === true)
    .map(({ properties }) => properties)
    .sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0)[0] ?? null
}
