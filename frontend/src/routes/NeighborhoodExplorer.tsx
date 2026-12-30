import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { skipToken, useQuery } from '@tanstack/react-query'
import { useLocation } from 'react-router-dom'
import { MAP_METRICS, parseMapMetric } from '../lib/mapMetrics'
import { api, weeklySeriesFile } from '../lib/api'
import { combineNeighborhoods, partialYearWarnings } from '../lib/combineNeighborhoods'
import { containingNeighborhood } from '../lib/containment'
import type { TrendGrain } from '../lib/contracts'
import { metricValue, signedPercent, yearSpan } from '../lib/format'
import { useDashboardParams } from '../lib/useUrlState'
import { annualTrendFromMonths } from '../lib/trendRange'
import { useDatasetMeta, useRelease } from '../lib/dataset'
import { weeklyTrend } from '../lib/weeklyTrend'
import { MetricGrid } from '../components/MetricGrid'
import { NeighborhoodPicker } from '../components/NeighborhoodPicker'
import { ErrorState, LoadingState } from '../components/States'
import { JunctionBreakdown } from '../components/JunctionBreakdown'
import { TrendChart } from '../components/TrendChart'
import { TrendRangeControl } from '../components/TrendRangeControl'
import { useMediaQuery } from '../lib/useMediaQuery'
import styles from './NeighborhoodExplorer.module.css'

const NeighborhoodMap = lazy(() => import('../components/NeighborhoodMap').then((module) => ({ default: module.NeighborhoodMap })))

function mapResolutionLocation({ pathname, search, hash }: Pick<Location, 'pathname' | 'search' | 'hash'>) {
  const params = new URLSearchParams(search)
  params.delete('trendFrom')
  params.delete('trendThrough')
  return `${pathname}?${params}${hash}`
}

export function NeighborhoodExplorer() {
  const state = useDashboardParams()
  const meta = useDatasetMeta()
  const { release, recoverRelease } = useRelease()
  const location = useLocation()
  const resolutionLocation = mapResolutionLocation(location)
  const [announcement, setAnnouncement] = useState('')
  const [resolving, setResolving] = useState(false)
  const [selectionPulse, setSelectionPulse] = useState(0)
  const [detailsOpen, setDetailsOpen] = useState(false)
  const stacked = useMediaQuery('(max-width: 960px)')
  const normalizationNotice = useRef('')
  const resolveGeneration = useRef(0)
  const resolveController = useRef<AbortController | null>(null)
  const neighborhoods = state.neighborhoods
  const neighborhood = neighborhoods.length === 1 ? neighborhoods[0] : undefined
  const grain = state.trendGrain
  const weeklyAvailable = Object.hasOwn(release.files, weeklySeriesFile)
  const weekly = useQuery({
    queryKey: ['weekly-series', release.releaseId],
    queryFn: grain === 'weekly' && weeklyAvailable ? ({ signal }) => api.weeklySeries(release, signal) : skipToken,
    select: (series) => {
      const monthPrecision = series.citywide[0]?.month !== undefined
      const points = weeklyTrend(series, {
        ids: neighborhoods, startYear: state.startYear, endYear: state.endYear,
        dataAsOf: meta.dataAsOf, monthRange: state.trendRange,
      })
      return { monthPrecision, points }
    },
    staleTime: Infinity,
  })
  const geo = useQuery({ queryKey: ['neighborhood-geojson', release.releaseId], queryFn: ({ signal }) => api.neighborhoods(release, signal), staleTime: Infinity })
  const explorer = useQuery({
    queryKey: ['explorer', release.releaseId, state.startYear, state.endYear],
    queryFn: ({ signal }) => api.explorer(release, state.startYear, state.endYear, signal),
    placeholderData: (previous, query) => query?.queryKey[1] === release.releaseId ? previous : undefined,
    staleTime: Infinity,
  })
  const summary = { ...explorer, data: explorer.data?.summary }
  const citywideTrend = {
    ...explorer,
    data: explorer.isPlaceholderData ? undefined : explorer.data?.citywideTrend,
    isSuccess: explorer.isSuccess && !explorer.isPlaceholderData,
    isLoading: explorer.isLoading || explorer.isPlaceholderData,
  }
  const context = useQuery({
    queryKey: ['neighborhood-context', release.releaseId, neighborhood, state.startYear, state.endYear],
    queryFn: neighborhood ? ({ signal }) => api.neighborhoodContext(release, neighborhood, state.startYear, state.endYear, signal) : skipToken,
    staleTime: Infinity,
  })

  const combined = useQuery({
    queryKey: ['neighborhood-series', release.releaseId],
    queryFn: neighborhoods.length > 1 ? ({ signal }) => {
      if (!Object.hasOwn(release.files, 'neighborhood-series.json')) throw new Error('This release cannot combine neighborhoods. Select one at a time to see its statistics.')
      return api.neighborhoodSeries(release, signal)
    } : skipToken,
    select: (series) => combineNeighborhoods(series, neighborhoods, state.startYear, state.endYear, meta),
    staleTime: Infinity,
  })

  useEffect(() => {
    if (!geo.data) return
    const known = new Set(geo.data.features.map((feature) => feature.properties.id))
    const valid = neighborhoods.filter((id) => known.has(id))
    if (valid.length === neighborhoods.length) return
    state.setNeighborhoods(valid, { replace: true })
    normalizationNotice.current = 'Unknown neighborhoods were removed from the selection. '
    setAnnouncement(normalizationNotice.current)
  }, [geo.data, neighborhoods, state.setNeighborhoods])

  function select(id: string | null, name?: string | null, search?: string) {
    const removed = id !== null && neighborhoods.includes(id)
    const next = id === null ? [] : removed ? neighborhoods.filter((selected) => selected !== id) : [...neighborhoods, id]
    state.setNeighborhoods(next, { search })
    setSelectionPulse((value) => value + 1)
    setAnnouncement(next.length === 0
      ? 'Neighborhood selection cleared. Loading Seattle citywide statistics.'
      : `${name ?? id} ${removed ? 'removed' : 'selected'}. Loading statistics.`)
  }

  const currentSelection = useRef({ select, resolutionLocation })
  useLayoutEffect(() => { currentSelection.current = { select, resolutionLocation } })

  function invalidateResolution() {
    resolveGeneration.current += 1
    resolveController.current?.abort()
    resolveController.current = null
  }

  useLayoutEffect(() => {
    invalidateResolution()
    setResolving(false)
    return invalidateResolution
  }, [resolutionLocation, release.releaseId])

  function selectManually(id: string | null, name?: string | null) {
    invalidateResolution()
    setResolving(false)
    select(id, name)
  }

  async function resolve(lat: number, lng: number) {
    invalidateResolution()
    const requestLocation = currentSelection.current.resolutionLocation
    const matchesLocation = () => requestLocation === mapResolutionLocation(window.location)
    if (!matchesLocation()) {
      setResolving(false)
      return
    }
    const inside = geo.data && containingNeighborhood(geo.data, lat, lng)
    if (inside) {
      setResolving(false)
      currentSelection.current.select(inside.id, inside.name, window.location.search)
      return
    }
    const generation = resolveGeneration.current
    const controller = new AbortController()
    resolveController.current = controller
    const isCurrent = () => generation === resolveGeneration.current && !controller.signal.aborted && matchesLocation()
    setResolving(true)
    try {
      const result = await api.resolveNeighborhood(release, lat, lng, controller.signal)
      if (!isCurrent()) return
      if (result.id) currentSelection.current.select(result.id, result.name, window.location.search)
      else setAnnouncement("That spot is outside Seattle's mapped neighborhoods.")
    } catch (error) {
      if (isCurrent()) {
        recoverRelease(error)
        setAnnouncement(error instanceof Error ? error.message : 'Could not find a neighborhood there.')
      }
    } finally {
      if (isCurrent()) {
        resolveController.current = null
        setResolving(false)
      }
    }
  }

  const initialLoading = geo.isLoading || summary.isLoading
  const initialError = geo.error ?? summary.error
  const panelReady = Boolean(geo.data && summary.data)
  const activeQuery = neighborhoods.length > 1 ? combined : neighborhood ? context : citywideTrend
  const junctionState = (panelReady && activeQuery.data?.junctionBreakdown)
    || (initialError ? 'failed'
      : neighborhoods.length > 1 && !Object.hasOwn(release.files, 'neighborhood-series.json') ? 'unavailable'
      : activeQuery.error && panelReady ? 'failed'
      : panelReady && activeQuery.data ? 'unavailable'
      : 'loading')
  const comparison = activeQuery.data?.comparison
  // Known before the statistics load, so the trend heading keeps its height.
  const comparable = comparison ? comparison.status === 'available'
    : meta.availableYears.filter((year) => year >= state.startYear && year <= state.endYear && !meta.partialYears.includes(year)).length >= 6
  const coverageWarnings = partialYearWarnings(meta, state.startYear, state.endYear)
  const { from, through } = state.trendRange
  const narrowed = from !== state.trendBounds.from || through !== state.trendBounds.through
  const chartMonths = activeQuery.data?.monthly.filter(({ period }) => period >= from && period <= through)
  const statisticsIdentity = JSON.stringify([neighborhoods, state.startYear, state.endYear])
  const inspectorName = neighborhoods.length > 1 ? `${neighborhoods.length} neighborhoods combined`
    : neighborhood ? context.data?.neighborhood.name ?? geo.data?.features.find((feature) => feature.properties.id === neighborhood)?.properties.name ?? 'Selected neighborhood'
    : 'Seattle citywide'
  const trendScope = inspectorName
  useEffect(() => {
    if (activeQuery.data && !activeQuery.isFetching && !activeQuery.error) {
      setAnnouncement(`${normalizationNotice.current}${inspectorName} statistics updated for ${state.startYear} to ${state.endYear}.`)
      normalizationNotice.current = ''
    }
  }, [activeQuery.dataUpdatedAt, activeQuery.isFetching, activeQuery.error, inspectorName, statisticsIdentity, state.startYear, state.endYear])

  function setTrendGrain(grain: TrendGrain) {
    state.setTrendGrain(grain)
    setAnnouncement(`${grain.charAt(0).toUpperCase() + grain.slice(1)} trend selected for ${trendScope}.`)
  }

  return (
    <div className={styles.page}>
      <div className="sr-only" aria-live="polite" aria-atomic="true">{announcement}</div>
      <section className={styles.command} aria-label="Neighborhood controls">
        <h1>Neighborhood Explorer</h1>
        <NeighborhoodPicker neighborhoods={geo.data} selectedIds={neighborhoods} onSelect={(id) => {
          const feature = geo.data?.features.find((item) => item.properties.id === id)
          selectManually(id, feature?.properties.name)
        }}/>
        <label className={styles.metricSelect}>Map metric
          <select className={styles.select} value={state.mapMetric} onChange={(event) => state.setMapMetric(parseMapMetric(event.target.value))}>
            {MAP_METRICS.map(([value, label]) => <option value={value} key={value}>{label}</option>)}
          </select>
        </label>
      </section>

      {(initialLoading || initialError) && <div className={styles.workspacePending}>
        {initialError ? <ErrorState error={initialError} onRetry={() => { void geo.refetch(); void summary.refetch() }}/> : <LoadingState/>}
      </div>}
      {geo.data && summary.data && (
        <div className={styles.workspace}>
          <section className={styles.mapPanel} aria-label="Neighborhood map">
            <Suspense fallback={<div className={styles.mapFallback}><LoadingState label="Loading map"/></div>}><NeighborhoodMap collection={geo.data} metrics={summary.data} metricKey={state.mapMetric} selectedIds={neighborhoods} pulseKey={selectionPulse} geometryRevision={geo.dataUpdatedAt} onResolve={resolve} busy={resolving || summary.isFetching} status={resolving ? 'Finding neighborhood…' : summary.isPlaceholderData ? 'Updating map…' : null}/></Suspense>
          </section>
          <aside
            className={styles.inspector}
            aria-busy={activeQuery.isFetching}
            aria-label={neighborhoods.length > 0 ? 'Selected neighborhood context' : 'Seattle citywide context'}
          >
            <div className={styles.inspectorHead}>
              <h2>{inspectorName}</h2>
              <p>{state.startYear}–{state.endYear} · all severity levels</p>
            </div>
            {activeQuery.error && <ErrorState error={activeQuery.error} onRetry={() => {
              void activeQuery.refetch()
            }}/>}
            <div className={styles.primaryBurden}>
              <span>Severity burden</span>
              <strong data-statistic>{metricValue(activeQuery.data?.metrics.totalSeverity ?? null)}</strong>
              <small data-statistic>{activeQuery.data ? `Mean ${metricValue(activeQuery.data.metrics.meanSeverity, 'decimal')} per collision` : <span role={activeQuery.isLoading ? 'status' : undefined}>{activeQuery.error ? 'Statistics unavailable' : `Loading ${inspectorName} statistics…`}</span>}</small>
            </div>
            {(activeQuery.data?.warnings ?? coverageWarnings).map((warning) => <p className={styles.warning} key={warning}>{warning}</p>)}
            <details id="neighborhood-details" className={styles.inspectorDetails} open={!stacked || detailsOpen} onToggle={(event) => { if (stacked) setDetailsOpen(event.currentTarget.open) }}>
              <summary>Collision and injury details</summary>
              <MetricGrid metrics={activeQuery.data?.metrics} variant="inspector"/>
            </details>
            <details className={styles.measures}>
              <summary>About these measures</summary>
              <p>Severity burden = injuries + 3 × serious injuries + 5 × fatalities. It adds up recorded harm and does not measure future risk.</p>
              <p>The weights are specific to this project, so these scores cannot be compared with another agency’s. Mean severity also rises when fewer minor crashes are recorded. Those records have fallen since 2015, so a higher mean does not necessarily mean collisions became more severe.</p>
              <p>{neighborhoods.length > 0
                ? 'Severity filters from the Citywide page do not apply here. Totals include only collisions assigned to the selected neighborhoods.'
                : 'Seattle totals include collisions that were not assigned to a neighborhood.'}</p>
            </details>
          </aside>
        </div>
      )}

      <section className={styles.trendSection} aria-label={`${trendScope} collision trend`}>
        <div className={styles.trendHead}>
          <div>
            <h2>Collision trends</h2>
            <p>{trendScope}</p>
            <div className={styles.grainControl} role="group" aria-label="Trend time interval">
              <button type="button" className={styles.grain} aria-pressed={grain === 'annual'} onClick={() => setTrendGrain('annual')}>Annual</button>
              <button type="button" className={styles.grain} aria-pressed={grain === 'monthly'} onClick={() => setTrendGrain('monthly')}>Monthly</button>
              <button type="button" className={styles.grain} aria-pressed={grain === 'weekly'} onClick={() => setTrendGrain('weekly')}>Weekly</button>
            </div>
          </div>
          {(comparison || activeQuery.isLoading) && <div className={styles.comparison} aria-busy={activeQuery.isLoading}>
            {!comparable ? <>
              <p>Trend comparison · {state.startYear}–{state.endYear}</p>
              <p className={styles.unavailable}>Needs six complete years</p>
            </> : <>
              <p>{comparison?.status === 'available' ? `${yearSpan(comparison.firstPeriod.years)} vs ${yearSpan(comparison.lastPeriod.years)}, yearly averages` : 'Loading trend comparison'}</p>
              <div><strong data-statistic>{signedPercent(comparison?.collisionChangePercent ?? null)}</strong> <span>collisions</span></div>
              <div><strong data-statistic>{signedPercent(comparison?.severityChangePercent ?? null)}</strong> <span>burden</span></div>
            </>}
          </div>}
          {comparable && (comparison || activeQuery.isLoading) && <p className={styles.caution}>Fewer minor crashes are recorded citywide than in 2015, so a fall in collisions does not show by itself that streets became safer.</p>}
        </div>
        {(grain !== 'weekly' || weekly.data?.monthPrecision) && <TrendRangeControl
          bounds={state.trendBounds} range={state.trendRange} onChange={state.setTrendRange}
        />}
        <div className={styles.trendBody} aria-busy={grain === 'weekly' ? weekly.isFetching : activeQuery.isFetching}>
          {grain === 'weekly' ? <>
            {!weeklyAvailable && <p className={styles.methodNote}>This release has no weekly data. Choose Annual or Monthly.</p>}
            {weekly.isLoading && <LoadingState label={`Loading ${trendScope} weekly trend`}/>}
            {weeklyAvailable && weekly.error && <ErrorState error={weekly.error} onRetry={() => { void weekly.refetch() }}/>}
            {weekly.data && !weekly.error && <>
              {!weekly.data.monthPrecision && <p className={styles.methodNote}>In this release, the weekly chart follows the year slider. To pick months, choose Annual or Monthly.</p>}
              <TrendChart grain="weekly" weekly={weekly.data.points}/>
            </>}
          </> : <>
            {activeQuery.isLoading && <LoadingState label={`Loading ${trendScope} trend`}/>}
            {activeQuery.error && !activeQuery.data && <p className={styles.methodNote}>The trend could not load. Use “Try again” above.</p>}
            {activeQuery.data && chartMonths && <TrendChart
              annual={grain === 'annual' && narrowed ? annualTrendFromMonths(chartMonths) : activeQuery.data.annual}
              monthly={chartMonths} grain={grain}
            />}
          </>}
        </div>
      </section>

      <JunctionBreakdown
        breakdown={junctionState}
        warnings={coverageWarnings} scope={inspectorName}
        years={state.startYear === state.endYear ? String(state.startYear) : `${state.startYear}–${state.endYear}`}
      />
    </div>
  )
}
