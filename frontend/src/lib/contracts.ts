import { z } from 'zod'
import { CITYWIDE_SEVERITIES } from './severity'

const year = z.number().int()
const years = z.array(year)
const nullableNumber = z.number().nullable()

export const metricDefinitionSchema = z.object({
  key: z.string(),
  label: z.string(),
  definition: z.string(),
  unit: z.string(),
})
export type MetricDefinition = z.infer<typeof metricDefinitionSchema>

export const datasetMetaSchema = z.object({
  dataAsOf: z.iso.date(),
  availableYears: z.tuple([year]).rest(year),
  partialYears: years,
  metricDefinitions: z.array(metricDefinitionSchema),
  neighborhoodCount: z.number().int(),
  collisionCount: z.number().int(),
  artifactVersion: z.string(),
  datasetVersion: z.string(),
  lastPublishedAt: z.string().nullable(),
})
export type DatasetMeta = z.infer<typeof datasetMetaSchema>

export const neighborhoodMetricSetSchema = z.object({
  id: z.string(),
  name: z.string(),
  collisionCount: z.number().int(),
  injuries: z.number().int(),
  seriousInjuries: z.number().int(),
  fatalities: z.number().int(),
  totalSeverity: z.number().int(),
  meanSeverity: nullableNumber,
  pedestrianCollisions: z.number().int(),
  intersectionShare: nullableNumber,
  nightShare: nullableNumber,
  weekendShare: nullableNumber,
})
export type NeighborhoodMetricSet = z.infer<typeof neighborhoodMetricSetSchema>

export const annualMetricSchema = neighborhoodMetricSetSchema.pick({
  collisionCount: true,
  injuries: true,
  seriousInjuries: true,
  fatalities: true,
  totalSeverity: true,
  meanSeverity: true,
}).extend({ year, isPartial: z.boolean() })
export type AnnualMetric = z.infer<typeof annualMetricSchema>

export const monthlyMetricSchema = annualMetricSchema.extend({
  period: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/),
  month: z.number().int().min(1).max(12),
})
export type MonthlyMetric = z.infer<typeof monthlyMetricSchema>

export type TrendGrain = 'annual' | 'monthly' | 'weekly'

const weeklyContributionSchema = z.object({
  weekStart: z.iso.date(),
  year,
  month: z.number().int().min(1).max(12).optional(),
  collisionCount: z.number().int().positive(),
  totalSeverity: z.number().int().nonnegative(),
})
export const weeklySeriesSchema = z.object({
  snapshotDate: z.iso.date(),
  citywide: z.array(weeklyContributionSchema),
  neighborhoods: z.record(z.string(), z.array(weeklyContributionSchema)),
}).refine(({ citywide, neighborhoods }) => {
  const hasMonth = citywide[0]?.month !== undefined
  return [citywide, ...Object.values(neighborhoods)]
    .every((rows) => rows.every((row) => (row.month !== undefined) === hasMonth))
}, { message: 'Weekly contributions must use the same month precision across the release.' })
export type WeeklySeries = z.infer<typeof weeklySeriesSchema>

const trendPeriodSchema = z.object({
  years,
  averageCollisions: z.number(),
  averageSeverityBurden: z.number(),
})
export const trendComparisonSchema = z.discriminatedUnion('status', [
  z.object({
    status: z.literal('available'),
    firstPeriod: trendPeriodSchema,
    lastPeriod: trendPeriodSchema,
    collisionChangePercent: nullableNumber,
    severityChangePercent: nullableNumber,
    message: z.string(),
  }),
  z.object({
    status: z.literal('insufficient_years'),
    firstPeriod: z.null(),
    lastPeriod: z.null(),
    collisionChangePercent: z.null(),
    severityChangePercent: z.null(),
    message: z.string(),
  }),
])
export type TrendComparison = z.infer<typeof trendComparisonSchema>

export const junctionBreakdownResponseSchema = z.object({
  collisionCount: z.number().int().nonnegative(),
  categories: z.array(z.object({
    key: z.string(),
    label: z.string(),
    collisionCount: z.number().int().nonnegative(),
    totalSeverity: z.number().int().nonnegative(),
    meanSeverity: nullableNumber,
  })),
}).refine((value) => value.categories.reduce((sum, item) => sum + item.collisionCount, 0) === value.collisionCount, 'category counts must sum to collisionCount')
export type JunctionBreakdownResponse = z.infer<typeof junctionBreakdownResponseSchema>

const trendContextSchema = z.object({
  selectedYears: years,
  metrics: neighborhoodMetricSetSchema,
  annual: z.array(annualMetricSchema),
  monthly: z.array(monthlyMetricSchema),
  comparison: trendComparisonSchema,
  warnings: z.array(z.string()),
  junctionBreakdown: junctionBreakdownResponseSchema.optional(),
})
export const neighborhoodContextSchema = trendContextSchema.extend({
  neighborhood: z.object({ id: z.string(), name: z.string() }),
})
export type NeighborhoodContext = z.infer<typeof neighborhoodContextSchema>

export const citywideTrendContextSchema = trendContextSchema.extend({
  scope: z.object({ id: z.literal('citywide'), name: z.string() }),
})
export type CitywideTrendContext = z.infer<typeof citywideTrendContextSchema>

export const neighborhoodPropertiesSchema = z.object({
  id: z.string(),
  name: z.string(),
  largeNeighborhood: z.string(),
})
export type NeighborhoodProperties = z.infer<typeof neighborhoodPropertiesSchema>

const positionSchema = z.tuple([z.number(), z.number()]).rest(z.number())
const polygonCoordinatesSchema = z.array(z.array(positionSchema))
const bboxSchema = z.union([
  z.tuple([z.number(), z.number(), z.number(), z.number()]),
  z.tuple([z.number(), z.number(), z.number(), z.number(), z.number(), z.number()]),
])
const neighborhoodGeometrySchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('Polygon'), coordinates: polygonCoordinatesSchema, bbox: bboxSchema.optional() }),
  z.object({ type: z.literal('MultiPolygon'), coordinates: z.array(polygonCoordinatesSchema), bbox: bboxSchema.optional() }),
])
export const neighborhoodFeatureCollectionSchema = z.object({
  type: z.literal('FeatureCollection'),
  features: z.array(z.object({
    type: z.literal('Feature'),
    id: z.union([z.string(), z.number()]).optional(),
    properties: neighborhoodPropertiesSchema,
    geometry: neighborhoodGeometrySchema,
    bbox: bboxSchema.optional(),
  })),
  bbox: bboxSchema.optional(),
})
export type NeighborhoodFeatureCollection = z.infer<typeof neighborhoodFeatureCollectionSchema>

const lineCoordinatesSchema = z.array(positionSchema)
export const highInjuryNetworkSchema = z.object({
  type: z.literal('FeatureCollection'),
  features: z.array(z.object({
    type: z.literal('Feature'),
    properties: z.record(z.string(), z.unknown()),
    geometry: z.discriminatedUnion('type', [
      z.object({ type: z.literal('LineString'), coordinates: lineCoordinatesSchema }),
      z.object({ type: z.literal('MultiLineString'), coordinates: z.array(lineCoordinatesSchema) }),
    ]),
  })),
})
export type HighInjuryNetwork = z.infer<typeof highInjuryNetworkSchema>

export const resolveResponseSchema = z.discriminatedUnion('method', [
  z.object({
    method: z.enum(['contains', 'boundary', 'nearest']),
    id: z.string(),
    name: z.string(),
    distanceMeters: nullableNumber,
  }),
  z.object({ method: z.literal('unassigned'), id: z.null(), name: z.null(), distanceMeters: nullableNumber }),
])
export type ResolveResponse = z.infer<typeof resolveResponseSchema>

export const citywideSummarySchema = z.object({
  selectedYears: years,
  severities: z.array(z.enum(CITYWIDE_SEVERITIES.map(([key]) => key))),
  metrics: neighborhoodMetricSetSchema,
  warnings: z.array(z.string()),
})
export type CitywideSummary = z.infer<typeof citywideSummarySchema>

export const heatmapResponseSchema = z.object({
  points: z.array(z.object({ lat: z.number(), lng: z.number(), weight: z.number().int() })),
  maxWeight: z.number().int(),
  collisionCount: z.number().int(),
})
export type HeatmapResponse = z.infer<typeof heatmapResponseSchema>

export const kdeResponseSchema = z.object({
  cells: z.array(z.object({ lat: z.number(), lng: z.number(), density: z.number() })),
  rows: z.number().int(),
  columns: z.number().int(),
  bounds: z.tuple([z.number(), z.number(), z.number(), z.number()]),
  collisionCount: z.number().int(),
})
export type KdeResponse = z.infer<typeof kdeResponseSchema>

export const shiftPeriodSchema = z.object({
  label: z.string(),
  years,
  collisionCount: z.number().int(),
  centroidLat: nullableNumber,
  centroidLng: nullableNumber,
})
export type ShiftPeriod = z.infer<typeof shiftPeriodSchema>

const populatedShiftPeriodSchema = shiftPeriodSchema.extend({ centroidLat: z.number(), centroidLng: z.number() })
export const spatialShiftResponseSchema = z.discriminatedUnion('status', [
  z.object({
    status: z.literal('available'),
    before: populatedShiftPeriodSchema,
    after: populatedShiftPeriodSchema,
    shiftMeters: z.number(),
    excludedYears: years,
  }),
  z.object({
    status: z.literal('insufficient_periods'),
    before: shiftPeriodSchema,
    after: shiftPeriodSchema,
    shiftMeters: z.null(),
    excludedYears: years,
  }),
])
export type SpatialShiftResponse = z.infer<typeof spatialShiftResponseSchema>

export const downtownComparisonResponseSchema = z.object({
  bbox: z.object({ xMin: z.number(), yMin: z.number(), xMax: z.number(), yMax: z.number() }),
  annual: z.array(z.object({
    year,
    downtownCollisions: z.number().int(),
    outerCollisions: z.number().int(),
    downtownMeanSeverity: nullableNumber,
    outerMeanSeverity: nullableNumber,
    isPartial: z.boolean(),
  })),
})
export type DowntownComparisonResponse = z.infer<typeof downtownComparisonResponseSchema>

const modeCountsSchema = z.object({
  walking: z.number().int().nonnegative(),
  biking: z.number().int().nonnegative(),
  motor: z.number().int().nonnegative(),
})
export type ModeCounts = z.infer<typeof modeCountsSchema>

const severeStreetGroupSchema = z.object({ key: z.string(), label: z.string(), miles: z.number(), severe: modeCountsSchema })
const nullablePerMile = z.number().nullable()

export const severeResponseSchema = z.discriminatedUnion('status', [
  z.object({ status: z.literal('unavailable'), selectedYears: years }),
  z.object({
    status: z.literal('available'),
    selectedYears: years,
    collisions: modeCountsSchema,
    severe: modeCountsSchema,
    fatal: modeCountsSchema,
    annual: z.array(z.object({ year, isPartial: z.boolean(), severe: modeCountsSchema, propertyDamageOnly: z.number().int().nonnegative() })),
    times: z.array(z.object({ day: z.number().int().min(0).max(6), startHour: z.number().int().min(0).max(21), severe: modeCountsSchema })),
    unknownHour: modeCountsSchema,
    months: z.array(z.object({
      month: z.number().int().min(1).max(12),
      dark: modeCountsSchema,
      twilight: modeCountsSchema,
      daylight: modeCountsSchema,
      unknown: modeCountsSchema,
    })),
    monthYears: years,
    streetTypes: z.array(severeStreetGroupSchema),
    speedLimits: z.array(severeStreetGroupSchema),
    unmatchedStreet: modeCountsSchema,
    corridors: z.array(z.object({
      name: z.string(),
      miles: z.number(),
      severe: modeCountsSchema,
      perMile: z.object({ all: nullablePerMile, walking: nullablePerMile, biking: nullablePerMile, motor: nullablePerMile }),
    })),
    points: z.array(z.object({ lat: z.number(), lng: z.number(), mode: z.enum(['walking', 'biking', 'motor']) })),
  }),
])
export type SevereResponse = z.infer<typeof severeResponseSchema>
export type SevereAnalysis = Extract<SevereResponse, { status: 'available' }>

const digestSchema = z.string().regex(/^[a-f0-9]{64}$/)
const releasePathSchema = z.string().regex(/^(?:[a-zA-Z0-9_-]+\/)*[a-zA-Z0-9_.-]+$/).refine((path) => !path.split('/').includes('..'))
export const releaseManifestSchema = z.object({
  schemaVersion: z.literal(1),
  releaseId: digestSchema,
  datasetVersion: z.string(),
  codeRevision: z.string(),
  dependencyFingerprint: z.string(),
  meta: datasetMetaSchema,
  files: z.record(releasePathSchema, z.object({ sha256: digestSchema, size: z.number().int().nonnegative() })),
})
export type ReleaseManifest = z.infer<typeof releaseManifestSchema>

export const explorerBundleSchema = z.object({
  summary: z.array(neighborhoodMetricSetSchema),
  citywideTrend: citywideTrendContextSchema,
})
export const neighborhoodBundleSchema = z.object({ contexts: z.record(z.string().regex(/^\d{4}-\d{4}$/), neighborhoodContextSchema) })
export const citywideBundleSchema = z.object({
  summary: citywideSummarySchema,
  heatmap: heatmapResponseSchema,
  kde: kdeResponseSchema,
  spatialShift: spatialShiftResponseSchema,
  downtownComparison: downtownComparisonResponseSchema,
})
const resolverGeometrySchema = neighborhoodGeometrySchema.refine((geometry) => {
  const polygons = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates
  return polygons.length > 0 && polygons.every((polygon) => polygon.length > 0 && polygon.every((ring) => {
    const first = ring[0]
    const last = ring.at(-1)
    return ring.length >= 4 && first && last && first[0] === last[0] && first[1] === last[1]
  }))
}, 'Resolver polygons must have closed rings with at least four positions.')
export const resolverBundleSchema = z.object({
  projection: z.string().min(1),
  features: z.array(z.object({
    id: z.string(),
    name: z.string(),
    area: z.number().nonnegative(),
    geometry: resolverGeometrySchema,
    projectedGeometry: resolverGeometrySchema,
  })).min(1),
})
export type ResolverBundle = z.infer<typeof resolverBundleSchema>

const additiveCount = z.number().int().nonnegative()
export const neighborhoodMonthSchema = z.object({
  period: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/),
  collisionCount: additiveCount,
  injuries: additiveCount,
  seriousInjuries: additiveCount,
  fatalities: additiveCount,
  totalSeverity: additiveCount,
  pedestrianCollisions: additiveCount,
  intersectionCollisions: additiveCount,
  nightCollisions: additiveCount,
  weekendCollisions: additiveCount,
  knownTimeCollisions: additiveCount.nullable(),
})
export const neighborhoodSeriesSchema = z.object({
  junctionCategories: z.array(z.object({ key: z.string(), label: z.string() })).optional(),
  neighborhoods: z.record(z.string(), z.object({
    junction: z.array(z.object({ year: z.number().int(), key: z.string(), collisionCount: additiveCount, totalSeverity: additiveCount })).optional(),
    monthly: z.array(neighborhoodMonthSchema),
  })),
})
export type NeighborhoodMonth = z.infer<typeof neighborhoodMonthSchema>
export type NeighborhoodSeries = z.infer<typeof neighborhoodSeriesSchema>
