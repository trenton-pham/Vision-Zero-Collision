import { assignedResolver } from '../fixtures'
import { mockReleaseUpdates, readMap, settledMap } from './static-helpers'
import AxeBuilder from '@axe-core/playwright'
import { expect, test } from '@playwright/test'
import { citywideBundleSchema, neighborhoodFeatureCollectionSchema } from '../../src/lib/contracts'

function deferred() {
  let release: (() => void) | undefined
  const promise = new Promise<void>((resolve) => { release = resolve })
  return { promise, release: () => release?.() }
}

test('map and keyboard selector share URL-backed neighborhood state', async ({ page }) => {
  await page.goto('/neighborhoods?start=2015&end=2026')
  await expect(page.getByRole('heading', { name: 'Neighborhood Explorer' })).toBeVisible()
  const picker = page.getByRole('combobox', { name: 'Neighborhood' })
  await picker.fill('Ballard')
  await expect(page.getByRole('option', { name: 'Ballard' })).toBeVisible()
  await picker.press('Enter')
  await expect(page).toHaveURL(/neighborhood=ballard/)
  await picker.press('Escape')
  const details = page.locator('#neighborhood-details')
  if (await details.getAttribute('open') === null) await details.locator(':scope > summary').click()
  await expect(page.getByRole('heading', { name: 'Ballard', exact: true })).toBeVisible()
  await expect(page.getByRole('complementary', { name: 'Selected neighborhood context' }).getByText('2026 partial · records received through August 31, 2026')).toBeVisible()
})

test('empty selection shows citywide context and supports URL-backed monthly grain', async ({ page }) => {
  await page.goto('/neighborhoods?start=2015&end=2026')
  await expect(page.getByRole('heading', { name: 'Collision trends' })).toBeVisible()
  const citywideInspector = page.getByRole('complementary', { name: 'Seattle citywide context' })
  if (await citywideInspector.locator('#neighborhood-details').getAttribute('open') === null) await citywideInspector.locator('#neighborhood-details > summary').click()
  await expect(citywideInspector.getByRole('heading', { name: 'Seattle citywide', exact: true })).toBeVisible()
  await expect(citywideInspector.getByText('106,050', { exact: true })).toBeVisible()
  await expect(citywideInspector.getByText('Night', { exact: true })).toHaveCount(0)
  await expect(citywideInspector.getByText('Weekend', { exact: true })).toHaveCount(0)
  await page.getByRole('button', { name: 'Monthly' }).click()
  await expect(page).toHaveURL(/grain=monthly/)
  await expect(page.getByRole('heading', { name: 'Collision trends' })).toBeVisible()
  await expect(page.getByText(/2026 is partial, with data through aug 31/i)).toBeVisible()

  const picker = page.getByRole('combobox', { name: 'Neighborhood' })
  await picker.fill('Ballard')
  await picker.press('Enter')
  const neighborhoodInspector = page.getByRole('complementary', { name: 'Selected neighborhood context' })
  if (await neighborhoodInspector.locator('#neighborhood-details').getAttribute('open') === null) await neighborhoodInspector.locator('#neighborhood-details > summary').click()
  await expect(neighborhoodInspector.getByRole('heading', { name: 'Ballard', exact: true })).toBeVisible()
  await expect(neighborhoodInspector.getByText('Night', { exact: true })).toHaveCount(0)
  await expect(neighborhoodInspector.getByText('Weekend', { exact: true })).toHaveCount(0)
  await expect(page.getByRole('heading', { name: 'Collision trends' })).toBeVisible()
  await page.getByRole('button', { name: 'Clear neighborhood selection' }).click()
  await expect(page.getByRole('complementary', { name: 'Seattle citywide context' })).toContainText('106,050')
  await expect(page.getByRole('heading', { name: 'Collision trends' })).toBeVisible()
})

test('citywide context follows the selected year range', async ({ page }) => {
  await page.goto('/neighborhoods?start=2025&end=2025')
  const citywideInspector = page.getByRole('complementary', { name: 'Seattle citywide context' })
  if (await citywideInspector.locator('#neighborhood-details').getAttribute('open') === null) await citywideInspector.locator('#neighborhood-details > summary').click()
  await expect(citywideInspector).toContainText('2025–2025 · all severity levels')
  await expect(citywideInspector.getByText('5,629', { exact: true })).toBeVisible()
})

test('heatmap scale waits for density data instead of showing an invalid range', async ({ page }) => {
  const pending = deferred()
  await page.route('**/data/releases/*/citywide/*/*.json', async (route) => {
    await pending.promise
    await route.continue()
  })
  await page.goto('/citywide?start=2025&end=2025&layer=heatmap')
  try {
    await expect(page.getByText('Loading citywide data', { exact: true })).toBeVisible()
    await expect(page.getByText(/^\d+ collisions?$/)).toHaveCount(0)
  } finally {
    pending.release()
  }
  await expect(page.getByText('1 collision', { exact: true })).toBeVisible()
  await expect(page.getByText(/^[1-9]\d+ collisions$/)).toBeVisible()
})

test('citywide analysis exposes independent severity controls', async ({ page }) => {
  await page.goto('/citywide?start=2021&end=2025')
  if (await page.locator('#severity-filters').getAttribute('open') === null) await page.locator('#severity-filters > summary').click()
  await page.getByText('Fatal', { exact: true }).click()
  await expect(page).toHaveURL(/severity=fatal/)
  await expect(page.getByRole('heading', { name: 'Citywide Analysis' })).toBeVisible()
  await expect(page.getByText('Shift in average location')).toBeVisible()
  await page.locator('#severity-filters').getByText('Unknown', { exact: true }).click()
  await expect(page).toHaveURL(/severity=fatal%2Cunknown/)
  await page.locator('#severity-filters').getByText('Unknown', { exact: true }).click()
  await expect(page).toHaveURL(/severity=fatal(?:&|$)/)
})

test('citywide analysis no longer shows the junction breakdown', async ({ page }) => {
  const pageErrors: Error[] = []
  page.on('pageerror', (error) => pageErrors.push(error))
  await page.goto('/citywide?start=2021&end=2025')
  await expect(page.getByText('Collision map', { exact: true })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Where collisions happen' })).toHaveCount(0)
  expect(pageErrors).toEqual([])
})

test('citywide Canvas stays painted through layers, zoom, and data changes', async ({ page }) => {
  const pageErrors: Error[] = []
  page.on('pageerror', (error) => pageErrors.push(error))
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.goto('/citywide?start=2025&end=2025&layer=heatmap')
  const map = await settledMap(page)
  const readCanvas = async () => {
    const { image, brightPixels } = await readMap(page)
    // In dark mode the basemap, labels, and controls alone give about 1,600 bright pixels.
    return { image, painted: brightPixels > 2200 }
  }
  await expect.poll(async () => (await readCanvas()).painted).toBe(true)
  const heatmap = await readCanvas()
  await page.getByRole('tab', { name: 'KDE density' }).click()
  await expect(page).toHaveURL(/layer=kde/)
  await expect(page.getByText(/^Loading citywide data/)).toBeHidden()
  await expect(page.getByText('Higher density')).toBeVisible()
  await expect.poll(async () => {
    const density = await readCanvas()
    return density.painted && density.image !== heatmap.image
  }).toBe(true)
  const density = await readCanvas()
  await page.getByRole('tab', { name: 'Heatmap', exact: true }).click()
  await expect(page.getByRole('tab', { name: 'Heatmap', exact: true })).toHaveAttribute('aria-selected', 'true')
  await expect.poll(async () => {
    const restored = await readCanvas()
    return restored.painted && restored.image !== density.image
  }).toBe(true)
  const beforeZoom = await readCanvas()

  await map.getByRole('button', { name: 'Zoom in', exact: true }).click()
  await expect.poll(async () => {
    const zoomed = await readCanvas()
    return zoomed.painted && zoomed.image !== beforeZoom.image
  }).toBe(true)
  const zoomed = await readCanvas()
  await map.getByRole('button', { name: 'Zoom out', exact: true }).click()
  await expect.poll(async () => {
    const restored = await readCanvas()
    return restored.painted && restored.image !== zoomed.image
  }).toBe(true)
  const beforeFilter = await readCanvas()

  const fatalResponse = page.waitForResponse((response) => {
    const url = new URL(response.url())
    return /\/citywide\/[^/]+\/8\.json$/.test(url.pathname)
  })
  if (await page.locator('#severity-filters').getAttribute('open') === null) await page.locator('#severity-filters > summary').click()
  await page.getByText('Fatal', { exact: true }).click()
  await expect(page.getByRole('checkbox', { name: 'Fatal', exact: true })).toBeChecked()
  await expect(page).toHaveURL(/severity=fatal(?:&|$)/)
  const fatalPayload: unknown = await (await fatalResponse).json()
  const fatal = citywideBundleSchema.parse(fatalPayload).summary
  const collisionCount = page.locator('dt').filter({ hasText: /^Collisions$/ }).locator('..').locator('dd')
  await expect(collisionCount).toHaveText(new Intl.NumberFormat('en-US').format(fatal.metrics.collisionCount))
  await expect(page.getByText(/^Loading citywide data/)).toBeHidden()
  await expect.poll(async () => {
    const filtered = await readCanvas()
    return filtered.painted && filtered.image !== beforeFilter.image
  }).toBe(true)
  const beforeYearChange = await readCanvas()

  const partialResponse = page.waitForResponse((response) => {
    const url = new URL(response.url())
    return /\/citywide\/\d+-2026\/8\.json$/.test(url.pathname)
  })
  await page.getByRole('slider', { name: 'End year' }).press('ArrowRight')
  await expect(page).toHaveURL(/end=2026(?:&|$)/)
  const partialPayload: unknown = await (await partialResponse).json()
  const partial = citywideBundleSchema.parse(partialPayload).summary
  await expect(collisionCount).toHaveText(new Intl.NumberFormat('en-US').format(partial.metrics.collisionCount))
  expect(partial.warnings.length).toBeGreaterThan(0)
  for (const warning of partial.warnings) await expect(page.getByText(warning, { exact: false })).toBeVisible()
  await expect(page.getByText(/^Loading citywide data/)).toBeHidden()
  await expect.poll(async () => {
    const changed = await readCanvas()
    return changed.painted && changed.image !== beforeYearChange.image
  }).toBe(true)

  const neighborhoodLink = page.getByRole('link', { name: 'Neighborhood Explorer', exact: true })
  if (await neighborhoodLink.isVisible()) await neighborhoodLink.click()
  else await page.getByRole('link', { name: 'Neighborhoods', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Neighborhood Explorer' })).toBeVisible()
  await settledMap(page)
  expect(pageErrors).toEqual([])
})

test('invalid severity links normalize in place and retain Unknown', async ({ page }) => {
  await page.goto('/neighborhoods?start=2025&end=2025')
  const before = await page.evaluate(() => history.length)
  await page.goto('/citywide?start=2025&end=2025&severity=bogus,unknown')
  await expect(page).toHaveURL(/severity=unknown(?:&|$)/)
  if (await page.locator('#severity-filters').getAttribute('open') === null) await page.locator('#severity-filters > summary').click()
  await expect(page.locator('#severity-filters').getByText('Unknown', { exact: true })).toBeVisible()
  await expect(page.getByText(/^Loading citywide data/)).toBeHidden()
  expect(await page.evaluate(() => history.length)).toBe(before + 1)
  await page.goBack()
  await expect(page).toHaveURL(/\/neighborhoods\?start=2025&end=2025/)
})

test('downtown comparison uses complete years only', async ({ page }) => {
  await page.goto('/citywide?start=2026&end=2026')
  await expect(page.getByText('No complete years in range')).toBeVisible()
  await expect(page.getByText('no complete year in range')).toBeVisible()
  await page.goto('/citywide?start=2025&end=2026')
  await expect(page.getByText('2025, the latest complete year selected')).toBeVisible()
})

test('a later map click wins when resolution replies arrive out of order', async ({ page }) => {
  const firstBlocked = deferred()
  const firstFinished = deferred()
  let firstRequests = 0
  let laterRequests = 0
  await page.route('**/data/releases/*/resolver.json', async (route) => {
    const firstLocation = firstRequests === 0
    if (firstLocation) {
      firstRequests += 1
      await firstBlocked.promise
    } else laterRequests += 1
    await route.fulfill({ json: assignedResolver(firstLocation ? 'ballard' : 'fremont', firstLocation ? 'Ballard' : 'Fremont') })
    if (firstLocation) firstFinished.release()
  })
  await page.goto('/neighborhoods?start=2025&end=2025')
  const map = await settledMap(page)
  await map.click({ position: { x: 100, y: 100 } })
  await expect.poll(() => firstRequests).toBeGreaterThanOrEqual(1)
  await map.click({ position: { x: 100, y: 60 } })
  await expect.poll(() => laterRequests).toBeGreaterThanOrEqual(1)
  await expect(page).toHaveURL(/neighborhood=fremont/)
  firstBlocked.release()
  await firstFinished.promise
  await expect(page).toHaveURL(/neighborhood=fremont/)
})

test('manual selection wins over a pending map resolution', async ({ page }) => {
  const mapBlocked = deferred()
  const mapFinished = deferred()
  let requests = 0
  await page.route('**/data/releases/*/resolver.json', async (route) => {
    requests += 1
    await mapBlocked.promise
    await route.fulfill({ json: assignedResolver('fremont', 'Fremont') })
    mapFinished.release()
  })
  await page.goto('/neighborhoods?start=2025&end=2025')
  const map = await settledMap(page)
  await map.click({ position: { x: 100, y: 100 } })
  await expect.poll(() => requests).toBeGreaterThanOrEqual(1)
  const picker = page.getByRole('combobox', { name: 'Neighborhood' })
  await picker.fill('Ballard')
  await picker.press('Enter')
  await expect(page).toHaveURL(/neighborhood=ballard/)
  mapBlocked.release()
  await mapFinished.promise
  await expect(page).toHaveURL(/neighborhood=ballard/)
})

test('a slider press that barely moves keeps the selected years', async ({ page }) => {
  await page.goto('/neighborhoods?start=2015&end=2025')
  for (const [name, year, move] of [['Start year', '2015', 1], ['End year', '2025', 1], ['Start year', '2015', -1]] as const) {
    const thumb = page.getByRole('slider', { name })
    const box = await thumb.boundingBox()
    if (!box) throw new Error(`${name} has no position`)
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
    await page.mouse.down()
    await page.mouse.move(box.x + box.width / 2 + move, box.y + box.height / 2)
    await page.mouse.up()
    await expect(thumb).toHaveAttribute('aria-valuenow', year)
  }
})

test('page styles stay the same after visiting other pages', async ({ page }) => {
  await page.goto('/')
  const isMobile = test.info().project.name === 'mobile'
  const go = (name: string) => page.getByRole('navigation', isMobile ? { name: 'Mobile navigation' } : {}).locator('visible=true').getByRole('link', { name }).click()
  const card = page.locator('[class*="featured"]').first()
  const modes = page.getByRole('group', { name: /^Show only one mode/ }).locator('div')
  const styleOf = (target: typeof card) => target.evaluate((element) => { const style = getComputedStyle(element); return [style.backgroundColor, style.display, style.width] })
  await expect(card).toBeVisible()
  const direct = await styleOf(card)
  await go('Serious & fatal')
  await expect(modes).toBeVisible()
  const directModes = await styleOf(modes)
  await go('Overview')
  await expect(card).toBeVisible()
  expect(await styleOf(card)).toEqual(direct)
  await go('Neighborhood')
  await expect(page.getByRole('heading', { name: 'Collision trends' })).toBeVisible()
  await go('Serious & fatal')
  await expect(modes).toBeVisible()
  expect(await styleOf(modes)).toEqual(directModes)
})

test('a slider drag adds one history entry', async ({ page }) => {
  await page.goto('/neighborhoods?start=2015&end=2026')
  const thumb = page.getByRole('slider', { name: 'Start year' })
  const box = await thumb.boundingBox()
  if (!box) throw new Error('Start-year slider has no visible bounds')
  const x = box.x + box.width / 2
  const y = box.y + box.height / 2
  const before = await page.evaluate(() => history.length)
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + 20, y, { steps: 5 })
  await page.mouse.move(x + 45, y, { steps: 5 })
  await page.mouse.up()
  await expect(page).not.toHaveURL(/start=2015(?:&|$)/)
  expect(await page.evaluate(() => history.length)).toBe(before + 1)
  await page.goBack()
  await expect(page).toHaveURL(/start=2015(?:&|$)/)
})

for (const route of ['neighborhoods', 'citywide']) {
  test(`${route} has no serious accessibility violations`, async ({ page }, testInfo) => {
    const pageErrors: Error[] = []
    page.on('pageerror', (error) => pageErrors.push(error))
    await page.goto(`/${route}?start=2020&end=2025`)
    await expect(page.locator('.maplibregl-map')).toBeVisible()
    if (route === 'citywide') {
      if (await page.locator('#severity-filters').getAttribute('open') === null) await page.locator('#severity-filters > summary').click()
      await page.getByText('Fatal', { exact: true }).click()
      await expect(page.getByRole('checkbox', { name: 'Fatal', exact: true })).toBeChecked()
      await page.getByRole('tab', { name: 'KDE density' }).click()
      await expect(page.getByText(/^Loading citywide data/)).toBeHidden()
    }
    const results = await new AxeBuilder({ page }).include('#main-content').analyze()
    expect(results.violations.filter((violation) => ['critical', 'serious'].includes(violation.impact ?? ''))).toEqual([])
    expect([390, 1440]).toContain(testInfo.project.use.viewport?.width)
    expect(pageErrors).toEqual([])
  })
}

test('capture finish-review surface', async ({ page }, testInfo) => {
  await page.goto('/neighborhoods?start=2015&end=2026&neighborhood=ballard&metric=collisionCount')
  await expect(page.getByRole('heading', { name: 'Ballard', exact: true })).toBeVisible()
  await page.screenshot({
    path: `../.impeccable/review/${testInfo.project.name}.png`,
    fullPage: true,
    animations: 'disabled',
  })
  await page.goto('/citywide?start=2018&end=2026&severity=serious-injury,fatal')
  await expect(page.getByRole('heading', { name: 'Citywide Analysis' })).toBeVisible()
  await expect(page.getByText('Collision map')).toBeVisible()
  await expect(page.getByText(/^Loading citywide data/)).toBeHidden()
  await page.screenshot({
    path: `../.impeccable/review/${testInfo.project.name}-citywide.png`,
    fullPage: true,
    animations: 'disabled',
  })
})

for (const navigation of ['years', 'grain', 'back', 'citywide']) {
  test(`navigation ${navigation} invalidates a pending map reply`, async ({ page }) => {
    const blocked = deferred()
    const finished = deferred()
    let requests = 0
    await page.route('**/data/releases/*/resolver.json', async (route) => {
      requests += 1
      await blocked.promise
      await route.fulfill({ json: assignedResolver('ballard', 'Ballard') })
      finished.release()
    })
    await page.goto('/neighborhoods?start=2021&end=2025')
    await settledMap(page)
    if (navigation === 'back') {
      await page.getByRole('button', { name: 'Monthly' }).click()
      await expect(page).toHaveURL(/grain=monthly/)
    }
    await page.locator('.maplibregl-map').click({ position: { x: 100, y: 100 } })
    await expect.poll(() => requests).toBe(1)
    if (navigation === 'years') {
      await page.getByRole('slider', { name: 'Start year' }).press('ArrowRight')
      await expect(page).toHaveURL(/start=2022(?:&|$)/)
      await expect(page.getByRole('complementary', { name: 'Seattle citywide context' })).toContainText('2022–2025')
    }
    if (navigation === 'grain') {
      await page.getByRole('button', { name: 'Monthly' }).click()
      await expect(page).toHaveURL(/grain=monthly/)
    }
    if (navigation === 'back') {
      await page.goBack()
      await expect(page).not.toHaveURL(/grain=monthly/)
    }
    if (navigation === 'citywide') {
      const link = page.getByRole('link', { name: 'Citywide Analysis', exact: true })
      if (await link.isVisible()) await link.click()
      else await page.getByRole('link', { name: 'Citywide', exact: true }).click()
      await expect(page).toHaveURL(/\/citywide/)
    }
    const expectedUrl = page.url()
    blocked.release()
    await finished.promise
    await expect(page).toHaveURL(expectedUrl)
    expect(new URL(page.url()).searchParams.has('neighborhood')).toBe(false)
  })
}

for (const navigation of ['years', 'grain']) {
  test(`polygon selection works after ${navigation} changes without a resolver request`, async ({ page }) => {
    let requests = 0
    await page.route('**/data/releases/*/resolver.json', async (route) => {
      requests += 1
      await route.continue()
    })
    await page.goto('/neighborhoods?start=2021&end=2025')
    await settledMap(page)
    if (navigation === 'years') {
      await page.getByRole('slider', { name: 'Start year' }).press('ArrowRight')
      await expect(page).toHaveURL(/start=2022(?:&|$)/)
    }
    else {
      await page.getByRole('button', { name: 'Monthly' }).click()
      await expect(page).toHaveURL(/grain=monthly/)
      await expect(page.getByRole('heading', { name: 'Collision trends' })).toBeVisible()
    }
    const expected = new URL(page.url()).searchParams
    await expect(page.getByRole('complementary', { name: 'Seattle citywide context' })).toContainText(`${expected.get('start')}–${expected.get('end')}`)
    const map = await settledMap(page)
    await map.scrollIntoViewIfNeeded()
    await map.click()
    await expect(page).toHaveURL(/neighborhood=denny-triangle/)
    expect(requests).toBe(0)
    const actual = new URL(page.url()).searchParams
    expect(actual.get('start')).toBe(expected.get('start'))
    expect(actual.get('end')).toBe(expected.get('end'))
    expect(actual.get('grain')).toBe(expected.get('grain'))
  })
}

test('double-clicking the map to zoom selects the neighborhood once', async ({ page }) => {
  await page.goto('/neighborhoods?start=2021&end=2025')
  await (await settledMap(page)).dblclick({ delay: 20 })
  await expect(page).toHaveURL(/neighborhood=denny-triangle/)
  await settledMap(page)
  expect(new URL(page.url()).searchParams.getAll('neighborhood')).toEqual(['denny-triangle'])
})

test('a dataset refresh repaints same-sized neighborhood geometry', async ({ page }) => {
  await page.clock.install()
  let metadataRequests = 0
  let geometryRequests = 0
  let featureCount = 0
  const originalUrl = await mockReleaseUpdates(page, (release) => {
    metadataRequests += 1
    return { ...release, releaseId: String(metadataRequests).repeat(64) }
  })
  await page.route('**/data/releases/*/neighborhoods.geojson', async (route) => {
    const response = await route.fetch({ url: originalUrl(route.request().url()) })
    const payload: unknown = await response.json()
    const collection = neighborhoodFeatureCollectionSchema.parse(payload)
    geometryRequests += 1
    if (geometryRequests === 1) featureCount = collection.features.length
    else {
      expect(collection.features).toHaveLength(featureCount)
      for (const feature of collection.features) {
        const polygon = feature.geometry.type === 'Polygon' ? feature.geometry.coordinates : feature.geometry.coordinates[0]
        const position = polygon?.[0]?.[0]
        if (!position) throw new Error('Neighborhood fixture has no polygon coordinate')
        position[0] += 0.005
      }
    }
    await route.fulfill({ json: collection })
  })
  await page.goto('/neighborhoods?start=2021&end=2025')
  const original = (await readMap(page)).image
  await page.clock.fastForward(300_001)
  await expect.poll(() => geometryRequests).toBe(2)
  await expect.poll(() => metadataRequests).toBe(2)
  await expect.poll(async () => (await readMap(page)).image).not.toBe(original)
})
