import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { SevereDarkness } from '../components/SevereDarkness'
import { SevereStreets } from '../components/SevereStreets'
import { SevereStreetType } from '../components/SevereStreetType'
import { SevereTrend } from '../components/SevereTrend'
import { SevereWhen } from '../components/SevereWhen'
import { SevereWho } from '../components/SevereWho'
import { EmptyState, ErrorState, LoadingState } from '../components/States'
import { severeQuery } from '../lib/api'
import { useRelease } from '../lib/dataset'
import { yearSpan } from '../lib/format'
import { countFor, modeLabel, modeTotal, plural, SEVERE_MODES, severeLede, subjectFor, type SevereMode } from '../lib/severeFindings'
import { useDashboardParams } from '../lib/useUrlState'
import styles from './SevereCollisions.module.css'

const choices: { value: SevereMode | null; label: string }[] = [
  { value: null, label: 'All' },
  ...SEVERE_MODES.map((mode) => ({ value: mode, label: modeLabel[mode] })),
]

const labelYears = (start: number, end: number) => start === end ? String(start) : yearSpan([start, end])

export function SevereCollisions() {
  const { startYear, endYear, severeMode, setSevereMode } = useDashboardParams()
  const { release } = useRelease()
  const query = useQuery({
    ...severeQuery(release, startYear, endYear),
    placeholderData: (previous, previousQuery) => previousQuery?.queryKey[1] === release.releaseId ? previous : undefined,
    staleTime: Infinity,
  })
  const requestedYears = labelYears(startYear, endYear)
  const data = query.data?.status === 'available' ? query.data : undefined
  const stale = query.isPlaceholderData
  const updating = stale && `Updating for ${requestedYears}…`
  // While new years load, the cards still hold the previous data, so they keep its label.
  const years = data ? labelYears(data.selectedYears[0]!, data.selectedYears.at(-1)!) : requestedYears
  const total = data ? modeTotal(data.severe) : 0
  return (
    <div className={styles.page}>
      <header className={styles.command}>
        <div>
          <h1>Serious &amp; fatal collisions</h1>
          <p className={styles.lede}>{updating && <span>{updating}</span>}<span className={stale ? styles.held : undefined}>{data ? severeLede(data.severe, data.fatal, severeMode, data.selectedYears[0]!, data.selectedYears.at(-1)!) : ' '}</span></p>
        </div>
        {query.data?.status !== 'unavailable' && <fieldset className={styles.mode}>
          <legend className="sr-only">Show only one mode in the time of day, darkness, streets and street type cards</legend>
          <div className={styles.choices}>
            {choices.map(({ value, label }) => (
              <label key={label}>
                <input type="radio" name="mode" checked={severeMode === value} onChange={() => setSevereMode(value)}/>
                <span data-press-feedback>{label}</span>
              </label>
            ))}
          </div>
          <span className={styles.scope}>Applies to time of day, darkness, streets and street type</span>
        </fieldset>}
      </header>

      <p className="sr-only" role="status">{data && !stale ? `${subjectFor(severeMode)}, ${years}: ${plural(countFor(data.severe, severeMode), 'severe collision', 'severe collisions')}.` : ''}</p>
      {query.isLoading && <LoadingState label="Loading serious and fatal collisions"/>}
      {query.error && <ErrorState error={query.error} onRetry={() => void query.refetch()}/>}
      {query.data?.status === 'unavailable' && (
        <div className={styles.unavailable}>
          <h2>Serious and fatal details are not in this release yet</h2>
          <p>They appear after the next data refresh. Overview, Neighborhoods and Citywide are unaffected.</p>
          <Link to={`/citywide?start=${startYear}&end=${endYear}`}>Open Citywide</Link>
        </div>
      )}
      {data && total === 0 && !stale && <EmptyState title={`No serious or fatal collisions in ${years}`} body="Choose a wider range of years to see who is involved, when, and the trend."/>}
      {data && (total > 0 || stale) && (
        <div className={styles.grid} aria-busy={stale}>
          <SevereWho data={data} years={years} updating={updating}/>
          <SevereWhen data={data} mode={severeMode} years={years} updating={updating}/>
          <SevereDarkness data={data} mode={severeMode} updating={updating}/>
          <SevereStreets data={data} mode={severeMode} years={years} updating={updating}/>
          <SevereStreetType data={data} mode={severeMode} years={years} updating={updating}/>
          <SevereTrend data={data} years={years} updating={updating}/>
        </div>
      )}
    </div>
  )
}
