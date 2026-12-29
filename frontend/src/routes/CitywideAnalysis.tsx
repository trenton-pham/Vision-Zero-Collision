import { lazy, Suspense, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { CheckIcon } from '../components/Icons'
import { MetricGrid } from '../components/MetricGrid'
import { ShiftInset } from '../components/ShiftInset'
import { EmptyState, ErrorState, LoadingState } from '../components/States'
import { citywideQuery } from '../lib/api'
import { useDatasetMeta, useRelease } from '../lib/dataset'
import { integer, metricValue, yearSpan } from '../lib/format'
import { useHeldHeight } from '../lib/useHeldHeight'
import { useMediaQuery } from '../lib/useMediaQuery'
import { useDashboardParams } from '../lib/useUrlState'
import { CITYWIDE_SEVERITIES, type CitywideSeverity } from '../lib/severity'
import styles from './CitywideAnalysis.module.css'

const CitywideMap = lazy(() => import('../components/CitywideMap').then((module) => ({ default: module.CitywideMap })))

export function CitywideAnalysis() {
  const state = useDashboardParams()
  const [filtersOpen, setFiltersOpen] = useState(false)
  const narrow = useMediaQuery('(max-width: 600px)')
  const { release } = useRelease()
  const { partialYears } = useDatasetMeta()
  const bundle = useQuery({
    ...citywideQuery(release, state.startYear, state.endYear, state.severities),
    placeholderData: (previous, query) => query?.queryKey[1] === release.releaseId ? previous : undefined,
    staleTime: Infinity,
  })
  const summary = { ...bundle, data: bundle.data?.summary }
  const currentBundle = {
    ...bundle,
    data: bundle.isPlaceholderData ? undefined : bundle.data,
    isSuccess: bundle.isSuccess && !bundle.isPlaceholderData,
  }
  const heatmap = { ...currentBundle, data: currentBundle.data?.heatmap }
  const kde = { ...currentBundle, data: currentBundle.data?.kde }
  const shift = { ...currentBundle, data: currentBundle.data?.spatialShift }
  const downtown = { ...currentBundle, data: currentBundle.data?.downtownComparison }
  const layerQuery = state.cityLayer === 'heatmap' ? heatmap : kde
  const firstError = summary.error ?? layerQuery.error ?? shift.error ?? downtown.error
  const completeDowntownYears = downtown.data?.annual.filter((item) => !item.isPartial) ?? []
  const latestCompleteDowntownYear = completeDowntownYears.at(-1)

  function toggleSeverity(value: CitywideSeverity) {
    state.setSeverities(state.severities.includes(value) ? state.severities.filter((item) => item !== value) : [...state.severities, value])
  }

  const shiftCard = useHeldHeight<HTMLElement>(!shift.data)
  const downtownCard = useHeldHeight<HTMLElement>(!downtown.data)
  const excludedYears = shift.data?.excludedYears ?? partialYears.filter((year) => year >= state.startYear && year <= state.endYear)
  const filterState = state.severities.length ? `${state.severities.length} selected` : 'all levels'

  return (
    <div className={styles.page}>
      <h1>Citywide Analysis</h1>
      <details id="severity-filters" className={styles.filters} open={!narrow || filtersOpen} onToggle={(event) => { if (narrow) setFiltersOpen(event.currentTarget.open) }}>
        <summary className={styles.filterToggle}>Severity filters · {filterState}</summary>
        <fieldset className={styles.severity}>
          <legend className="sr-only">Severity</legend>
          <span className={styles.filterLabel}>Severity · {filterState}</span>
          {CITYWIDE_SEVERITIES.map(([value, label]) => <label key={value}><input type="checkbox" checked={state.severities.includes(value)} onChange={() => toggleSeverity(value)}/><span className={styles.pill} data-press-feedback><CheckIcon/>{label}</span></label>)}
          {state.severities.length > 0 && <button type="button" className={styles.showAll} onClick={() => state.setSeverities([])}>Show all levels</button>}
        </fieldset>
      </details>

      {summary.isLoading && <LoadingState label="Loading citywide data"/>}
      <p className="sr-only" role="status">{!summary.isLoading && (summary.isFetching || layerQuery.isFetching || shift.isFetching || downtown.isFetching) ? 'Loading citywide data…' : ''}</p>
      {firstError && <ErrorState error={firstError} onRetry={() => {
        void bundle.refetch()
      }}/>}
      {summary.data && !summary.isLoading && (
        <>
          {summary.data.warnings.map((warning) => <div className={styles.warning} key={warning}>{warning}. Left out of the average-location and downtown comparisons.</div>)}
          <div className={styles.workspace} aria-busy={summary.isFetching || layerQuery.isFetching}>
            <section className={styles.mapCard}>
              <div className={styles.mapHead}>
                <div><h2>Collision map</h2><p>{summary.isPlaceholderData ? 'Updating…' : `${integer.format(summary.data.metrics.collisionCount)} records`}</p></div>
                <div className={styles.tabs} role="tablist" aria-label="Density analysis layer" onKeyDown={(event) => {
                  if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return
                  event.preventDefault()
                  const next = event.key === 'Home' ? 'heatmap' : event.key === 'End' ? 'kde' : document.activeElement?.id === 'heatmap-tab' ? 'kde' : 'heatmap'
                  state.setCityLayer(next)
                  document.getElementById(`${next}-tab`)?.focus()
                }}>
                  <button className={styles.tab} id="heatmap-tab" role="tab" aria-controls="density-panel" tabIndex={state.cityLayer === 'heatmap' ? 0 : -1} aria-selected={state.cityLayer === 'heatmap'} onClick={() => state.setCityLayer('heatmap')}>Heatmap</button>
                  <button className={styles.tab} id="kde-tab" role="tab" aria-controls="density-panel" tabIndex={state.cityLayer === 'kde' ? 0 : -1} aria-selected={state.cityLayer === 'kde'} onClick={() => state.setCityLayer('kde')}>KDE density</button>
                </div>
              </div>
              <div id="density-panel" className={styles.density} role="tabpanel" aria-labelledby={`${state.cityLayer}-tab`} tabIndex={0}>
                {!summary.isPlaceholderData && summary.data.metrics.collisionCount === 0 ? <EmptyState title="No collisions match" body="Widen the year range or clear a severity filter."/> : <Suspense fallback={<LoadingState label="Loading map"/>}><CitywideMap layer={state.cityLayer} heatmap={heatmap.data} kde={kde.data} downtown={downtown.data}/></Suspense>}
              </div>
              <div className={styles.mapNotes}>
                <p hidden={state.cityLayer !== 'kde'}>Heavier lines mark areas with more recorded collisions. This shows where collisions have been recorded, but it does not predict where they will happen next.</p>
                <p hidden={state.cityLayer !== 'heatmap'}>Each circle covers one grid cell. Larger circles mean more collisions.</p>
              </div>
            </section>
            <div className={styles.analysis}>
              <aside className={styles.figures} aria-label="Citywide figures" data-statistics-summary aria-busy={summary.isFetching}>
                <MetricGrid metrics={summary.data.metrics} variant="headline"/>
              </aside>
              <section className={styles.shiftCard} {...shiftCard}>
                <div>
                  <h2>Shift in average location</h2>
                  <strong data-statistic={shift.data?.shiftMeters != null ? '' : undefined}>{shift.data?.shiftMeters == null ? '—' : `${integer.format(shift.data.shiftMeters)} m`}</strong>
                  <p>{!shift.data ? 'Updating the average collision location for the years and levels selected.' : shift.data.status === 'available' ? `The average collision location moved this far from ${yearSpan(shift.data.before.years)} to ${yearSpan(shift.data.after.years)}.` : 'Select complete years from before and after the start of 2020.'}</p>
                  {shift.data?.status !== 'insufficient_periods' && <div className={styles.periods}><span><i/>{shift.data ? yearSpan(shift.data.before.years) : 'Before 2020'}</span><span><i className={styles.after}/>{shift.data ? yearSpan(shift.data.after.years) : '2020 onward'}</span></div>}
                  {excludedYears.length > 0 && <small>{excludedYears.join(', ')} is partial and left out.</small>}
                </div>
                {shift.data?.status === 'available' && downtown.data
                  ? <ShiftInset className={styles.inset} shift={shift.data} bbox={downtown.data.bbox} kde={kde.data}/>
                  : !shift.data && <div className={styles.inset}/>}
              </section>
              <section className={styles.downtownCard} {...downtownCard}>
                <div className={styles.downtownHead}>
                  <div>
                    <h2>Downtown vs rest of Seattle</h2>
                    <div className={styles.seriesLegend} aria-hidden="true"><span><i className={styles.downtownSwatch}/>Downtown</span><span><i className={styles.outerSwatch}/>Rest of Seattle</span></div>
                  </div>
                  <p>
                    <span>Downtown mean severity</span>
                    <strong data-statistic={latestCompleteDowntownYear?.downtownMeanSeverity != null ? '' : undefined}>{metricValue(latestCompleteDowntownYear?.downtownMeanSeverity ?? null, 'decimal')}</strong>
                    <span>{latestCompleteDowntownYear ? `${latestCompleteDowntownYear.year}, the latest complete year selected` : downtown.data ? 'No complete year in range' : 'Loading comparison'}</span>
                  </p>
                </div>
                <div className={styles.chart}>
                  {downtown.data && (completeDowntownYears.length ? <div role="img" aria-label="Complete-year collision comparison. Thick line shows downtown collisions. Thin line shows the rest of Seattle.">
                    <ResponsiveContainer width="100%" height="100%">
                      <LineChart data={completeDowntownYears} margin={{ top: 8, right: 16, bottom: 0, left: 0 }}>
                        <CartesianGrid stroke="var(--rule)" vertical={false}/>
                        <XAxis dataKey="year" stroke="var(--ink-2)" tickLine={false} axisLine={false} minTickGap={12} tick={{ fontSize: 12 }}/>
                        <YAxis width={40} allowDecimals={false} stroke="var(--ink-2)" tickLine={false} axisLine={false} tick={{ fontSize: 12 }} tickFormatter={(value: number) => value >= 1000 ? `${value / 1000}k` : String(value)}/>
                        <Tooltip contentStyle={{ background: 'var(--surface)', color: 'var(--ink)', border: '1px solid var(--rule-strong)', borderRadius: 'var(--radius-nested)', boxShadow: 'var(--shadow-float)' }} itemStyle={{ color: 'var(--ink)' }}/>
                        <Line dataKey="downtownCollisions" name="Downtown" stroke="var(--ink)" strokeWidth={3} dot={completeDowntownYears.length === 1 && { r: 4, fill: 'var(--ink)' }} isAnimationActive={false}/>
                        <Line dataKey="outerCollisions" name="Rest of Seattle" stroke="var(--rule-strong)" strokeWidth={2} dot={completeDowntownYears.length === 1 && { r: 4, fill: 'var(--rule-strong)' }} isAnimationActive={false}/>
                      </LineChart>
                    </ResponsiveContainer>
                  </div> : <EmptyState title="No complete years in range" body="Choose a range with at least one complete year."/>)}
                </div>
                {(!downtown.data || completeDowntownYears.length > 0) && <details className={styles.chartData}><summary>View comparison data</summary><div role="region" aria-label="Comparison data" tabIndex={0}><table><caption>Complete-year collision counts</caption><thead><tr><th scope="col">Year</th><th scope="col">Downtown</th><th scope="col">Rest of Seattle</th></tr></thead><tbody>{completeDowntownYears.map((row) => <tr key={row.year}><th scope="row">{row.year}</th><td>{integer.format(row.downtownCollisions)}</td><td>{integer.format(row.outerCollisions)}</td></tr>)}</tbody></table></div></details>}
              </section>
            </div>
          </div>
          <details data-statistics-summary className={styles.secondaryMetrics}>
            <summary>More collision measures</summary>
            <MetricGrid metrics={summary.data.metrics} variant="secondary"/>
            <p>Severity burden = injuries + 3 × serious injuries + 5 × fatalities. Mean severity is that total divided by the number of collisions. The weights are specific to this project, so these scores cannot be compared with another agency’s. Mean severity also rises when fewer minor crashes are recorded. Those records have fallen since 2015, so a higher mean does not necessarily mean collisions became more severe.</p>
          </details>
        </>
      )}
    </div>
  )
}
