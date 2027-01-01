import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { describe, expect, it } from 'vitest'
import { useDashboardParams } from '../src/lib/useUrlState'
import { DatasetMetaProvider } from '../src/lib/dataset'
import type { DatasetMeta } from '../src/lib/contracts'
import { datasetMeta } from './fixtures'

function Harness() {
  const state = useDashboardParams()
  const location = useLocation()
  return <><output>{state.startYear}/{state.endYear}/{state.neighborhoods.join(',')}/{state.mapMetric}/{state.trendGrain}</output><output data-testid="layer">{state.cityLayer}</output><output data-testid="mode">{String(state.severeMode)}</output><output data-testid="severities">{state.severities.join(',')}</output><output data-testid="url">{location.search}</output><button onClick={() => state.setNeighborhoods(['ballard'])}>Select</button><button onClick={() => state.setTrendGrain('monthly')}>Monthly</button></>
}

describe('URL-backed dashboard state', () => {
  it('restores years, neighborhood, and metric from the URL', () => {
    render(<MemoryRouter initialEntries={['/neighborhoods?start=2018&end=2024&neighborhood=fremont&metric=fatalities']}><Harness/></MemoryRouter>)
    expect(screen.getByText('2018/2024/fremont/fatalities/annual')).toBeInTheDocument()
  })

  it('updates selection through search parameters', async () => {
    const user = userEvent.setup()
    render(<DatasetMetaProvider meta={datasetMeta}><MemoryRouter initialEntries={['/neighborhoods']}><Harness/></MemoryRouter></DatasetMetaProvider>)
    await user.click(screen.getByRole('button', { name: 'Select' }))
    expect(screen.getByText('2015/2026/ballard/totalSeverity/annual')).toBeInTheDocument()
  })

  it('stores monthly grain in the URL and defaults invalid grain to annual', async () => {
    const user = userEvent.setup()
    render(<DatasetMetaProvider meta={datasetMeta}><MemoryRouter initialEntries={['/neighborhoods?grain=quarterly']}><Harness/></MemoryRouter></DatasetMetaProvider>)
    expect(screen.getByText('2015/2026//totalSeverity/annual')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Monthly' }))
    expect(screen.getByText('2015/2026//totalSeverity/monthly')).toBeInTheDocument()
  })

  it('derives year bounds and defaults from dataset metadata', () => {
    const meta: DatasetMeta = {
      dataAsOf: '2027-02-28',
      availableYears: [2015, 2016, 2027],
      partialYears: [2027],
      metricDefinitions: [],
      neighborhoodCount: 94,
      collisionCount: 110000,
      artifactVersion: 'v3',
      datasetVersion: '20270308-hash',
      lastPublishedAt: '2027-03-08T11:17:00Z',
    }
    render(
      <DatasetMetaProvider meta={meta}>
        <MemoryRouter initialEntries={['/neighborhoods?end=2030']}><Harness/></MemoryRouter>
      </DatasetMetaProvider>,
    )
    expect(screen.getByText('2015/2027//totalSeverity/annual')).toBeInTheDocument()
  })

  it.each([['', 'kde'], ['?layer=kde', 'kde'], ['?layer=heatmap', 'heatmap'], ['?layer=bogus', 'kde']])('opens %j on the %s layer', (search, layer) => {
    render(<MemoryRouter initialEntries={[`/citywide${search}`]}><Harness/></MemoryRouter>)
    expect(screen.getByTestId('layer')).toHaveTextContent(layer)
  })

  it('keeps unknown severity and removes invalid values from the URL', async () => {
    render(<MemoryRouter initialEntries={['/citywide?severity=bogus,unknown,fatal']}><Harness/></MemoryRouter>)
    expect(screen.getByTestId('severities')).toHaveTextContent('unknown,fatal')
    await waitFor(() => expect(screen.getByTestId('url')).toHaveTextContent('severity=unknown%2Cfatal'))
  })

  it.each(['walking', 'biking', 'motor'])('restores the severe mode %s', (mode) => {
    render(<MemoryRouter initialEntries={[`/severe?mode=${mode}`]}><Harness/></MemoryRouter>)
    expect(screen.getByTestId('mode')).toHaveTextContent(mode)
  })

  it.each(['', 'bogus', 'Walking'])('removes the invalid severe mode %j from the URL and keeps the other parameters', async (mode) => {
    render(<MemoryRouter initialEntries={[`/severe?start=2021&end=2025&mode=${mode}`]}><Harness/></MemoryRouter>)
    expect(screen.getByTestId('mode')).toHaveTextContent('null')
    await waitFor(() => expect(screen.getByTestId('url')).toHaveTextContent('?start=2021&end=2025'))
    expect(screen.getByTestId('url')).not.toHaveTextContent('mode')
  })

  it.each(['collisionCount', 'totalSeverity', 'pedestrianCollisions', 'fatalities'])('restores the supported map metric %s', (metric) => {
    render(<DatasetMetaProvider meta={datasetMeta}><MemoryRouter initialEntries={[`/neighborhoods?metric=${metric}`]}><Harness/></MemoryRouter></DatasetMetaProvider>)
    expect(screen.getByText(`2015/2026//${metric}/annual`)).toBeInTheDocument()
  })

  it.each(['', 'bogus', 'injuries', 'name'])('normalizes unsupported map metric %s and preserves other parameters', async (metric) => {
    render(<DatasetMetaProvider meta={datasetMeta}><MemoryRouter initialEntries={[`/neighborhoods?start=2021&end=2025&metric=${metric}&severity=bogus,unknown&grain=monthly&neighborhood=ballard`]}><Harness/></MemoryRouter></DatasetMetaProvider>)
    expect(screen.getByText('2021/2025/ballard/totalSeverity/monthly')).toBeInTheDocument()
    await waitFor(() => {
      const query = new URLSearchParams(screen.getByTestId('url').textContent ?? '')
      expect(query.has('metric')).toBe(false)
      expect(query.get('start')).toBe('2021')
      expect(query.get('end')).toBe('2025')
      expect(query.get('grain')).toBe('monthly')
      expect(query.get('neighborhood')).toBe('ballard')
      expect(query.get('severity')).toBe('unknown')
    })
  })
})

describe('multiple URL neighborhoods', () => {
  it('deduplicates and sorts repeated parameters while retaining filters', async () => {
    render(<DatasetMetaProvider meta={datasetMeta}><MemoryRouter initialEntries={['/neighborhoods?neighborhood=fremont&neighborhood=ballard&neighborhood=fremont&start=2021&grain=monthly']}><Harness/></MemoryRouter></DatasetMetaProvider>)
    expect(screen.getByText('2021/2026/ballard,fremont/totalSeverity/monthly')).toBeInTheDocument()
    await waitFor(() => {
      const query = new URLSearchParams(screen.getByTestId('url').textContent ?? '')
      expect(query.getAll('neighborhood')).toEqual(['ballard', 'fremont'])
      expect(query.get('start')).toBe('2021')
      expect(query.get('grain')).toBe('monthly')
    })
  })
})
