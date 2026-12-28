import AxeBuilder from '@axe-core/playwright'
import { expect, test } from '@playwright/test'
import { neighborhoodBundleSchema, releaseManifestSchema } from '../../src/lib/contracts'
import { assignedResolver } from '../fixtures'
import { mapDiffers, mapMatches, mockReleaseUpdates, readMap, settledMap } from './static-helpers'

test('combined totals and trends follow keyboard selection, removal, and history', async ({ page, request }) => {
  let seriesRequests = 0
  page.on('request', (request) => { if (request.url().endsWith('/neighborhood-series.json')) seriesRequests += 1 })
  const release = releaseManifestSchema.parse(await (await request.get('/data/current.json')).json())
  const root = `/data/releases/${release.releaseId}`
  const contexts = await Promise.all(['ballard', 'fremont'].map(async (id) => neighborhoodBundleSchema.parse(await (await request.get(`${root}/neighborhoods/${id}.json`)).json()).contexts['2021-2025']))
  const expected = contexts.reduce((sum, context) => sum + (context?.metrics.collisionCount ?? 0), 0)
  await page.goto('/neighborhoods?start=2021&end=2025')
  const picker = page.getByRole('combobox', { name: 'Neighborhood', exact: true })
  await picker.fill('Ballard')
  await picker.press('Enter')
  await expect(page.getByRole('heading', { name: 'Ballard', exact: true })).toBeVisible()
  expect(seriesRequests).toBe(0)
  await picker.fill('Fremont')
  await picker.press('Enter')
  await expect(page.getByRole('heading', { name: '2 neighborhoods combined', exact: true })).toBeVisible()
  await expect(picker).toHaveValue('')
  await expect(picker).toHaveAttribute('aria-expanded', 'true')
  await picker.press('Escape')
  const inspector = page.getByRole('complementary', { name: 'Selected neighborhood context' })
  if (await inspector.locator('#neighborhood-details').getAttribute('open') === null) await inspector.locator('#neighborhood-details > summary').click()
  await expect(inspector.getByText(expected.toLocaleString('en-US'), { exact: true })).toBeVisible()
  expect(new URL(page.url()).searchParams.getAll('neighborhood')).toEqual(['ballard', 'fremont'])
  await page.getByRole('button', { name: 'Monthly', exact: true }).click()
  await expect(page.getByRole('img', { name: /^Monthly trend chart/ })).toBeVisible()
  expect(seriesRequests).toBe(1)
  await page.getByRole('button', { name: 'Remove Fremont', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Ballard', exact: true })).toBeVisible()
  await page.goBack()
  await expect(page.getByRole('heading', { name: '2 neighborhoods combined', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Monthly', exact: true })).toHaveAttribute('aria-pressed', 'true')
  expect(seriesRequests).toBe(1)
  await page.getByRole('button', { name: 'Clear neighborhood selection' }).click()
  await expect(page.getByRole('heading', { name: 'Seattle citywide', exact: true })).toBeVisible()
  expect(new URL(page.url()).searchParams.getAll('neighborhood')).toEqual([])
})

test('map clicks add and remove neighborhoods from an existing selection', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.route('**/data/releases/*/resolver.json', async (route) => { await route.fulfill({ json: assignedResolver('fremont', 'Fremont') }) })
  await page.goto('/neighborhoods?start=2025&end=2025&neighborhood=ballard')
  await expect(page.getByRole('heading', { name: 'Ballard', exact: true })).toBeVisible()
  const map = await settledMap(page)
  await map.click({ position: { x: 100, y: 100 } })
  await expect(page.getByRole('heading', { name: '2 neighborhoods combined', exact: true })).toBeVisible()
  expect(new URL(page.url()).searchParams.getAll('neighborhood')).toEqual(['ballard', 'fremont'])
  await map.click({ position: { x: 150, y: 150 } })
  await expect(page.getByRole('heading', { name: 'Ballard', exact: true })).toBeVisible()
  expect(new URL(page.url()).searchParams.getAll('neighborhood')).toEqual(['ballard'])
})

test('combined selection has accessible controls and fits desktop and mobile', async ({ page }) => {
  await page.goto('/neighborhoods?neighborhood=ballard&neighborhood=fremont')
  await expect(page.getByRole('heading', { name: '2 neighborhoods combined', exact: true })).toBeVisible()
  await expect(page.getByRole('complementary', { name: 'Selected neighborhood context' })).toHaveAttribute('aria-busy', 'false')
  await expect(page.getByRole('button', { name: 'Remove Ballard' })).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0)
  const viewport = page.viewportSize()
  if (viewport && viewport.width <= 600) {
    const details = page.locator('#neighborhood-details')
    if (await details.getAttribute('open') === null) await details.locator(':scope > summary').click()
    const widths = await details.evaluate((element) => ({
      details: element.getBoundingClientRect().width,
      inspector: element.parentElement!.clientWidth - 2 * parseFloat(getComputedStyle(element.parentElement!).paddingLeft),
    }))
    expect(widths.inspector - widths.details).toBeLessThanOrEqual(2)
  }
  for (const theme of ['light', 'dark']) {
    await page.getByRole('combobox', { name: 'Appearance' }).selectOption(theme)
    const result = await new AxeBuilder({ page }).analyze()
    expect(result.violations.filter((violation) => ['serious', 'critical'].includes(violation.impact ?? ''))).toEqual([])
  }
})

test('old releases explain unavailable combined data and retain singleton results', async ({ page }) => {
  await mockReleaseUpdates(page, (release) => {
    const files = { ...release.files }
    delete files['neighborhood-series.json']
    return { ...release, files }
  })
  await page.goto('/neighborhoods?neighborhood=ballard&neighborhood=fremont')
  await expect(page.getByText(/This release cannot combine neighborhoods/)).toBeVisible()
  await page.getByRole('button', { name: 'Remove Fremont' }).click()
  await expect(page.getByRole('heading', { name: 'Ballard', exact: true })).toBeVisible()
  await expect(page.getByRole('complementary', { name: 'Selected neighborhood context' })).toHaveAttribute('aria-busy', 'false')
})

test('changing trend interval or metric preserves a manually panned map', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/neighborhoods?neighborhood=ballard&neighborhood=fremont')
  await expect(page.getByRole('complementary', { name: 'Selected neighborhood context' })).toHaveAttribute('aria-busy', 'false')
  const map = await settledMap(page)
  await map.scrollIntoViewIfNeeded()
  const before = (await readMap(page)).image
  const box = await map.boundingBox()
  if (!box) throw new Error('Map is not visible')
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width / 2 + 50, box.y + box.height / 2 + 40, { steps: 10 })
  await page.mouse.up()
  await expect.poll(() => mapDiffers(page, before)).toBe(true)
  const panned = (await readMap(page)).image
  await page.getByRole('button', { name: 'Monthly', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Monthly', exact: true })).toHaveAttribute('aria-pressed', 'true')
  expect(await mapMatches(page, panned)).toBe(true)
  const metric = page.getByRole('combobox', { name: 'Map metric', exact: true })
  await metric.selectOption('fatalities')
  await expect.poll(() => mapDiffers(page, panned)).toBe(true)
  await metric.selectOption('totalSeverity')
  await expect.poll(() => mapMatches(page, panned)).toBe(true)
})

test('selecting many neighborhoods keeps the map in place and the page within its width', async ({ page }) => {
  await page.goto('/neighborhoods')
  const map = page.locator('.maplibregl-map')
  await expect(map).toBeVisible()
  const before = (await map.boundingBox())!.y
  const picker = page.getByRole('combobox', { name: 'Neighborhood', exact: true })
  const names = ['Ballard', 'Broadview', 'Fremont', 'Georgetown', 'Greenwood', 'Interbay', 'Roosevelt', 'Wallingford']
  for (const name of names) {
    await picker.fill(name)
    await picker.press('Enter')
    await expect(page.getByRole('button', { name: `Remove ${name}` })).toBeAttached()
  }
  await picker.press('Escape')
  await expect(page.getByRole('heading', { name: '8 neighborhoods combined' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Clear neighborhood selection' })).toBeInViewport()
  expect((await map.boundingBox())!.y).toBeCloseTo(before, 0)
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0)
})

test('only the severity burden map uses the severity colors', async ({ page }) => {
  await page.goto('/neighborhoods')
  const scale = page.getByRole('img', { name: /^Neighborhood map scale/ })
  const gray = () => scale.locator('li').evaluateAll((steps) => steps.map((step) => {
    const [red, green, blue] = getComputedStyle(step).backgroundColor.match(/\d+/g)!
    return red === green && green === blue
  }))
  await expect(page.getByRole('combobox', { name: 'Map metric' })).toHaveValue('totalSeverity')
  await expect(scale).toContainText('Severity burden')
  expect(await gray()).toEqual(Array(6).fill(false))
  for (const [metric, label] of [['collisionCount', 'Collisions'], ['pedestrianCollisions', 'Pedestrian-involved'], ['fatalities', 'Fatalities']] as const) {
    await page.getByRole('combobox', { name: 'Map metric' }).selectOption(metric)
    await expect(scale).toContainText(label)
    expect(await gray()).toEqual(Array(6).fill(true))
    await expect(page.getByRole('region', { name: /^Severity ramp/ })).toHaveCount(0)
  }
})

test('dragging a chart month shows the month above the handle', async ({ page }) => {
  await page.goto('/neighborhoods')
  const thumb = page.getByRole('slider', { name: 'Chart end month' })
  await thumb.scrollIntoViewIfNeeded()
  const label = () => thumb.evaluate((element) => {
    const { content, opacity } = getComputedStyle(element, '::before')
    return { opacity, matches: content === `"${element.getAttribute('aria-valuetext')}"` }
  })
  expect((await label()).opacity).toBe('0')
  const box = (await thumb.boundingBox())!
  await page.mouse.move(box.x, box.y + box.height / 2)
  await page.mouse.down()
  await page.mouse.move(box.x - 60, box.y + box.height / 2, { steps: 5 })
  expect(await label()).toEqual({ opacity: '1', matches: true })
  await page.screenshot({ path: test.info().outputPath('bubble.png') })
  await page.mouse.up()
  await expect(page).toHaveURL(/trendThrough=/)
  const dragged = await thumb.getAttribute('aria-valuetext')
  await page.keyboard.press('ArrowLeft')
  await expect(thumb).not.toHaveAttribute('aria-valuetext', dragged!)
  expect(await label()).toEqual({ opacity: '1', matches: true })
})

test('the trend heading keeps its height while statistics load', async ({ page }) => {
  await page.goto('/neighborhoods?start=2021&end=2025')
  const controls = page.getByRole('group', { name: 'Chart date range' })
  await expect(page.getByText('Needs six complete years')).toBeVisible()
  const top = async () => controls.evaluate((element) => element.getBoundingClientRect().top - element.parentElement!.getBoundingClientRect().top)
  const before = await top()
  let release: () => void = () => {}
  const held = new Promise<void>((resolve) => { release = resolve })
  await page.route('**/neighborhoods/ballard.json', async (route) => { await held; await route.continue() })
  const picker = page.getByRole('combobox', { name: 'Neighborhood', exact: true })
  await picker.fill('Ballard')
  await picker.press('Enter')
  await expect(page.getByRole('complementary', { name: 'Selected neighborhood context' })).toHaveAttribute('aria-busy', 'true')
  expect(await top()).toBeCloseTo(before, 0)
  release()
  await expect(page.getByRole('complementary', { name: 'Selected neighborhood context' })).toHaveAttribute('aria-busy', 'false')
  expect(await top()).toBeCloseTo(before, 0)
})

test('the title and search keep their room at tablet widths', async ({ page }) => {
  await page.goto('/neighborhoods?neighborhood=ballard')
  await expect(page.getByRole('button', { name: 'Remove Ballard' })).toBeVisible()
  for (const width of [601, 700, 760, 768, 900, 960, 961]) {
    await page.setViewportSize({ width, height: 900 })
    const room = await page.evaluate(() => {
      const input = document.querySelector('main input[role=combobox]')!
      const title = document.createRange()
      title.selectNodeContents(document.querySelector('main h1')!)
      const text = title.getBoundingClientRect(), search = input.parentElement!.getBoundingClientRect()
      return { search: input.clientWidth, overlap: text.right > search.left && text.bottom > search.top }
    })
    expect(room.overlap, `title at ${width}`).toBe(false)
    expect(room.search, `search at ${width}`).toBeGreaterThan(200)
  }
})

test('month controls show their full text at phone widths', async ({ page }) => {
  await page.goto('/neighborhoods')
  const controls = page.getByRole('group', { name: 'Chart date range' })
  await expect(controls).toBeVisible()
  for (const width of [320, 390, 600]) {
    await page.setViewportSize({ width, height: 844 })
    const cut = await controls.evaluate((group) => {
      const right = group.getBoundingClientRect().right
      return [...group.querySelectorAll('select, button')].filter((control) => control.scrollWidth > control.clientWidth + 1 || control.getBoundingClientRect().right > right).length
    })
    expect(cut, `controls cut off at ${width}`).toBe(0)
  }
})
