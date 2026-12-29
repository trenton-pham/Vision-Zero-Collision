import AxeBuilder from '@axe-core/playwright'
import { expect, test, type APIRequestContext, type Page } from '@playwright/test'
import { releaseManifestSchema, severeResponseSchema } from '../../src/lib/contracts'
import { mapDiffers, mapMatches, readMap, settledMap } from './static-helpers'

async function severe(request: APIRequestContext, start: number, end: number) {
  const release = releaseManifestSchema.parse(await (await request.get('/data/current.json')).json())
  const data = severeResponseSchema.parse(await (await request.get(`/data/releases/${release.releaseId}/severe/${start}-${end}.json`)).json())
  if (data.status !== 'available') throw new Error('release has no severe data')
  return data
}

const total = (counts: { walking: number; biking: number; motor: number }) => counts.walking + counts.biking + counts.motor
const whenGrid = (page: Page) => page.getByRole('table', { name: /^Severe collisions by time of day and weekday/ })
const noOverflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)

test('route, navigation and the 2021 to 2025 figures', async ({ page, request }) => {
  const mobile = test.info().project.name === 'mobile'
  await page.goto('/citywide?start=2021&end=2025')
  const link = mobile ? page.getByRole('navigation', { name: 'Mobile navigation' }).getByRole('link', { name: 'Serious & fatal' }) : page.locator('aside').getByRole('link', { name: 'Serious & fatal' })
  await link.click()
  await expect(page).toHaveURL(/\/severe/)
  await expect(page.getByRole('heading', { level: 1, name: 'Serious & fatal collisions' })).toBeVisible()
  await page.goto('/severe?start=2021&end=2025')
  await expect(page.getByText('1,269 recorded collisions from 2021 to 2025 seriously injured or killed someone, 143 of them fatal.')).toBeVisible()
  await expect(page.getByRole('heading', { level: 2, name: 'People walking are in 53% of fatal collisions and 36% of severe ones' })).toBeVisible()
  await expect(page.getByRole('heading', { level: 2, name: '38% of severe collisions happen between 3 pm and 9 pm' })).toBeVisible()
  await expect(page.getByRole('heading', { level: 2, name: 'Severe collisions went from 221 to 246 while minor-crash records went from 5,764 to 3,800' })).toBeVisible()
  await expect(page.getByText('27 severe collisions have no recorded hour')).toBeVisible()
  const data = await severe(request, 2021, 2025)
  expect(total(data.severe)).toBe(1269)
  expect(data.annual.map((row) => total(row.severe))).toEqual([221, 257, 299, 246, 246])
  expect(await noOverflow(page)).toBe(true)
})

test('four mobile links fit with 44 px targets', async ({ page }) => {
  test.skip(test.info().project.name !== 'mobile')
  await page.goto('/severe')
  // The shell remounts when the release loads, so links measured earlier can be detached.
  await expect(page.getByRole('slider', { name: 'End year' })).toBeAttached()
  const links = page.getByRole('navigation', { name: 'Mobile navigation' }).getByRole('link')
  await expect(links).toHaveCount(4)
  for (const box of await links.evaluateAll((items) => items.map((item) => item.getBoundingClientRect().toJSON()))) {
    expect(box.height).toBeGreaterThanOrEqual(44)
    expect(box.width).toBeGreaterThanOrEqual(44)
    expect(box.right).toBeLessThanOrEqual(390)
  }
  expect(await noOverflow(page)).toBe(true)
})

test('year slicing changes the numbers and the headings', async ({ page, request }) => {
  await page.goto('/severe?start=2021&end=2025')
  const wide = await severe(request, 2021, 2025)
  const narrow = await severe(request, 2024, 2025)
  expect(total(narrow.severe)).toBeLessThan(total(wide.severe))
  await page.goto('/severe?start=2024&end=2025')
  await expect(page.getByText(`${total(narrow.severe).toLocaleString('en-US')} recorded collisions from 2024 to 2025 seriously`)).toBeVisible()
  await expect(page.getByText('All modes · 2024–2025').first()).toBeVisible()
  await page.goto('/severe?start=2025&end=2025')
  const single = await severe(request, 2025, 2025)
  await expect(page.getByText(`${total(single.severe)} recorded collisions in 2025 seriously`)).toBeVisible()
  await expect(page.getByRole('heading', { level: 2, name: /^Choose two complete years/ })).toBeVisible()
})

test('shares, hour blocks and property damage match the published figures', async ({ page, request }) => {
  const data = await severe(request, 2021, 2025)
  await page.goto('/severe?start=2021&end=2025')
  await page.getByText('Show data table').first().click()
  const shares = page.getByRole('table', { name: /^Share of all, severe and fatal collisions by mode/ })
  await expect(shares.getByRole('row', { name: /People walking/ })).toContainText('5.5%')
  await expect(shares.getByRole('row', { name: /People walking/ })).toContainText('36.3%')
  await expect(shares.getByRole('row', { name: /People biking/ })).toContainText('3.3%')
  await expect(shares.getByRole('row', { name: /People biking/ })).toContainText('11.6%')
  await expect(shares.getByRole('row', { name: /Motor vehicle only/ })).toContainText('91.3%')
  await expect(shares.getByRole('row', { name: /Motor vehicle only/ })).toContainText('52.1%')
  const totals = await whenGrid(page).locator('tbody tr td:last-child').allTextContents()
  expect(totals.map((text) => Number(text.replaceAll(',', '')))).toEqual([160, 66, 86, 113, 163, 252, 219, 183])
  const annual = page.getByRole('table', { name: 'Severe collisions per year by mode' })
  const rows = await annual.locator('tbody tr').evaluateAll((items) => items.map((row) => [...row.querySelectorAll('td')].slice(0, 3).map((cell) => Number(cell.textContent?.replaceAll(',', '')))))
  expect(rows).toEqual(data.annual.map((row) => [row.severe.walking, row.severe.biking, row.severe.motor]))
  await page.getByText('Show data table').last().click()
  const trend = page.getByRole('table', { name: /^Serious or fatal and property damage only/ })
  const trendRows = await trend.locator('tbody tr').evaluateAll((items) => items.map((row) => [...row.querySelectorAll('td')].slice(0, 2).map((cell) => Number(cell.textContent?.replaceAll(',', '')))))
  expect(trendRows).toEqual(data.annual.map((row) => [total(row.severe), row.propertyDamageOnly]))
  expect([trendRows[0]?.[1], trendRows.at(-1)?.[1]]).toEqual([5764, 3800])
  const description = await page.getByRole('img', { name: /^Two line charts per year/ }).getAttribute('aria-label')
  for (const row of data.annual) expect(description).toContain(`${row.year} ${total(row.severe).toLocaleString('en-US')}`)
})

test('mode filter updates the time grid, the URL, and survives reload', async ({ page, request }) => {
  const data = await severe(request, 2021, 2025)
  await page.goto('/severe?start=2021&end=2025')
  await page.locator('label', { hasText: /^Walking$/ }).click()
  await expect(page).toHaveURL(/mode=walking/)
  const walkingKnown = data.times.reduce((sum, cell) => sum + cell.severe.walking, 0)
  await expect(page.getByText('People walking · 2021–2025')).toHaveCount(4)
  const totals = await whenGrid(page).locator('tbody tr td:last-child').allTextContents()
  expect(totals.reduce((sum, text) => sum + Number(text.replaceAll(',', '')), 0)).toBe(walkingKnown)
  await expect(page.getByRole('heading', { level: 2, name: /involving people walking happen between/ })).toBeVisible()
  await expect(page.getByRole('heading', { level: 2, name: /^People walking are in 53% of fatal/ })).toBeVisible()
  await expect(page.getByText('461 severe collisions are counted as walking, 76 of them fatal.')).toBeVisible()
  await page.reload()
  await expect(page.getByRole('radio', { name: 'Walking' })).toBeChecked()
  await page.locator('label', { hasText: /^All$/ }).click()
  await expect(page).not.toHaveURL(/mode=/)
  await expect(page.getByText('Filters time of day, darkness, streets and street type.')).toBeVisible()
})

test('invalid mode is removed from the URL', async ({ page }) => {
  await page.goto('/severe?start=2021&end=2025&mode=bogus')
  await expect(page).not.toHaveURL(/mode=/)
  await expect(page).toHaveURL(/start=2021&end=2025/)
  await expect(page.getByRole('radio', { name: 'All' })).toBeChecked()
})

test('the mode control works from the keyboard', async ({ page }) => {
  test.skip(test.info().project.name === 'mobile', 'no keyboard on the touch project')
  await page.goto('/severe?start=2021&end=2025')
  await page.getByRole('radio', { name: 'All' }).focus()
  await page.keyboard.press('ArrowRight')
  await expect(page.getByRole('radio', { name: 'Walking' })).toBeChecked()
  await expect(page).toHaveURL(/mode=walking/)
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('ArrowRight')
  await expect(page.getByRole('radio', { name: 'Motor vehicle only' })).toBeChecked()
  await expect(page).toHaveURL(/mode=motor/)
  const group = page.getByRole('group', { name: 'Show only one mode in the time of day, darkness, streets and street type cards' })
  await expect(group).toBeVisible()
  const box = await page.getByRole('radio', { name: 'Motor vehicle only' }).evaluate((input) => input.closest('label')?.getBoundingClientRect().height ?? 0)
  expect(box).toBeGreaterThanOrEqual(44)
})

test('a partial year is labeled by coverage and drawn hollow', async ({ page }) => {
  await page.goto('/severe?start=2015&end=2026')
  await expect(page.getByText('The dashed bar is 2026, a partial year (to Aug 31).')).toBeVisible()
  await expect(page.locator('svg circle[fill="var(--surface)"]')).toHaveCount(2)
  await expect(page.locator('svg tspan', { hasText: 'to Aug 31' })).toHaveCount(2)
  await expect(page.locator('[data-partial]')).toHaveCount(3)
  for (const text of ['162', '9,904', '3,800', '2015', '2025']) {
    await expect(page.locator('svg text').filter({ hasText: new RegExp(`^${text}$`) })).toHaveCount(1)
  }
  await page.getByText('Show data table').first().click()
  await expect(page.getByRole('row', { name: /2026.*Partial, to Aug 31/ }).first()).toBeVisible()
  expect(await noOverflow(page)).toBe(true)
})

test('no accessibility violations in light and dark', async ({ page }) => {
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme })
    await page.goto('/severe?start=2015&end=2026')
    await expect(page.getByRole('heading', { level: 2, name: /^People walking are in/ })).toBeVisible()
    await page.getByText('Show data table').first().click()
    const result = await new AxeBuilder({ page }).analyze()
    expect(result.violations.map((item) => `${scheme} ${item.id}`)).toEqual([])
  }
})

test('a release without severe files shows the unavailable state, not an error', async ({ page }) => {
  await page.route('**/data/current.json', async (route) => {
    const response = await route.fetch()
    const release = await response.json()
    release.files = Object.fromEntries(Object.entries(release.files).filter(([path]) => !path.startsWith('severe/')))
    await route.fulfill({ response, json: release })
  })
  await page.goto('/severe?start=2021&end=2025')
  await expect(page.getByRole('heading', { name: 'Serious and fatal details are not in this release yet' })).toBeVisible()
  await expect(page.getByText('They will appear after the next data refresh.')).toBeVisible()
  await expect(page.getByRole('alert')).toHaveCount(0)
  await expect(page.getByRole('link', { name: 'Open Citywide' })).toHaveAttribute('href', '/citywide?start=2021&end=2025')
  await page.getByRole('link', { name: 'Open Citywide' }).click()
  await expect(page).toHaveURL(/\/citywide\?start=2021&end=2025/)
})

test('a published unavailable response shows the same state', async ({ page }) => {
  await page.route('**/severe/*.json', (route) => route.fulfill({ json: { status: 'unavailable', selectedYears: [2021, 2022, 2023, 2024, 2025] } }))
  await page.goto('/severe?start=2021&end=2025')
  await expect(page.getByRole('heading', { name: 'Serious and fatal details are not in this release yet' })).toBeVisible()
})

test('a failed request offers a retry', async ({ page }) => {
  let fail = true
  await page.route('**/severe/*.json', (route) => fail ? route.fulfill({ status: 500, json: { detail: 'Boom' } }) : route.continue())
  await page.goto('/severe?start=2021&end=2025')
  await expect(page.getByRole('alert')).toContainText('Boom')
  fail = false
  await page.getByRole('button', { name: 'Try again' }).click()
  await expect(page.getByRole('heading', { level: 2, name: /^People walking are in/ })).toBeVisible()
})

test('a range with too few known-hour collisions claims no pattern', async ({ page }) => {
  await page.goto('/severe?start=2021&end=2025&mode=biking')
  await expect(page.getByRole('heading', { level: 2, name: /involving people biking happen between/ })).toBeVisible()
  await page.route('**/severe/*.json', async (route) => {
    const response = await route.fetch()
    const body = await response.json()
    body.times = body.times.map((cell: { severe: object }) => ({ ...cell, severe: { walking: 0, biking: 0, motor: 0 } }))
    body.times[0].severe.biking = 5
    await route.fulfill({ response, json: body })
  })
  await page.goto('/severe?start=2022&end=2025&mode=biking')
  await expect(page.getByRole('heading', { level: 2, name: 'Too few collisions to show a time pattern' })).toBeVisible()
  await expect(page.getByText(/Only 5 severe collisions have a recorded hour/)).toBeVisible()
})

test('changing years holds the layout and never pairs an old finding with new years', async ({ page }) => {
  await page.goto('/severe?start=2015&end=2026')
  await expect(page.getByRole('heading', { level: 2, name: /minor-crash records/ })).toBeVisible()
  const height = () => page.evaluate(() => document.documentElement.scrollHeight)
  const before = await height()
  let release = () => {}
  const held = new Promise<void>((resolve) => { release = resolve })
  await page.route('**/severe/*.json', async (route) => { await held; await route.continue() })
  await page.getByRole('slider', { name: 'Start year' }).focus()
  await page.keyboard.press('ArrowRight')
  await expect(page.getByRole('heading', { level: 2, name: 'Updating for 2016–2026…', exact: true })).toHaveCount(6)
  await expect(page.getByRole('heading', { level: 2, name: /minor-crash records/ })).toHaveCount(0)
  await expect(page.locator('main section > p:first-of-type').filter({ hasText: '2016–2026' })).toHaveCount(0)
  await expect(page.getByRole('table', { name: /2016–2026/ })).toHaveCount(0)
  await expect(page.getByRole('img', { name: /2016–2026/ })).toHaveCount(0)
  await expect(streetTable(page)).toHaveAccessibleName(/2015–2026/)
  expect(Math.abs(await height() - before)).toBeLessThanOrEqual(1)
  release()
  await expect(page.getByRole('heading', { level: 2, name: /minor-crash records/ })).toBeVisible()
})

test('yearly mode counts never cover a bar or each other', async ({ page }) => {
  for (const range of ['2025', '2021-2025', '2019-2025', '2015-2025', '2015-2026']) {
    const [start, end = start] = range.split('-')
    await page.goto(`/severe?start=${start}&end=${end}`)
    const chart = page.getByRole('img', { name: /^Severe collisions per year/ })
    await expect(chart).toBeVisible()
    const { labels, covered } = await chart.evaluate((element) => {
      const boxes = (items: Iterable<Element>) => [...items].filter((item) => getComputedStyle(item).visibility !== 'hidden').map((item) => ({ text: item.textContent, box: item.getBoundingClientRect() }))
      const labels = boxes(element.querySelectorAll('[class*="value"]'))
      const bars = boxes(element.querySelectorAll('[class*="bar"]'))
      const hits = (a: DOMRect, b: DOMRect) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1
      return { labels: labels.length, covered: labels.flatMap((a, index) => [...bars, ...labels.slice(index + 1)].filter((b) => hits(a.box, b.box)).map((b) => `${a.text} on ${b.text || 'bar'}`)) }
    })
    expect(labels, range).toBeGreaterThanOrEqual(3)
    expect(covered, range).toEqual([])
  }
})

test('going from two years to one never moves the page', async ({ page }) => {
  await page.goto('/severe?start=2024&end=2025')
  const card = page.locator('main section').first()
  await expect(streetTable(page)).toBeVisible()
  const top = async () => (await card.boundingBox())!.y + await page.evaluate(() => scrollY)
  const before = await top()
  let release = () => {}
  const held = new Promise<void>((resolve) => { release = resolve })
  await page.route('**/severe/*.json', async (route) => { await held; await route.continue() })
  await page.getByRole('slider', { name: 'Start year' }).focus()
  await page.keyboard.press('ArrowRight')
  await expect(page.getByRole('heading', { level: 2, name: 'Updating for 2025…', exact: true })).toHaveCount(6)
  expect(Math.abs(await top() - before)).toBeLessThanOrEqual(1)
  release()
})

test('only a partial end year has a dashed slider handle', async ({ page }) => {
  const border = () => page.getByRole('slider', { name: 'End year' }).evaluate((thumb) => getComputedStyle(thumb, '::after').borderTopStyle)
  await page.goto('/severe?start=2021&end=2025')
  await expect(whenGrid(page)).toBeVisible()
  expect(await border()).toBe('solid')
  await page.goto('/severe?start=2021&end=2026')
  await expect(whenGrid(page)).toBeVisible()
  expect(await border()).toBe('dashed')
})

test('chart labels stay apart on the smallest phones', async ({ page }) => {
  for (const width of [320, 341, 360]) {
    await page.setViewportSize({ width, height: 800 })
    await page.goto('/severe?start=2015&end=2026')
    await expect(streetTable(page)).toBeVisible()
    const overlaps = await page.locator('main').evaluate((main) => {
      const text = (node: Element) => { const range = document.createRange(); range.selectNodeContents(node); return range.getBoundingClientRect() }
      return ['table thead th[scope="col"]', 'svg text', '[aria-label^="Severe collisions by month and light"] > div:last-of-type > span'].flatMap((selector) => {
        const boxes = [...main.querySelectorAll(selector)].filter((node) => node.textContent?.trim() && !node.querySelector('button, .sr-only') && node.getClientRects().length).map((node) => ({ text: node.textContent, box: text(node) }))
        return boxes.flatMap((a, index) => boxes.slice(index + 1)
          .filter((b) => a.box.left < b.box.right && b.box.left < a.box.right && a.box.top < b.box.bottom && b.box.top < a.box.bottom)
          .map((b) => `${a.text} / ${b.text}`))
      })
    })
    expect(overlaps, `${width}px`).toEqual([])
  }
})

test('trend labels never overlap', async ({ page }) => {
  for (const range of ['start=2015&end=2026', 'start=2021&end=2026', 'start=2015&end=2025']) {
    await page.goto(`/severe?${range}`)
    const charts = page.getByRole('img', { name: /^Two line charts per year/ })
    await expect(charts.locator('svg text').first()).toBeVisible()
    const overlaps = await charts.locator('svg').evaluateAll((items) => items.flatMap((svg) => {
      const boxes = [...svg.querySelectorAll('text')].map((text) => ({ text: text.textContent, box: text.getBoundingClientRect() }))
      return boxes.flatMap((a, index) => boxes.slice(index + 1)
        .filter((b) => a.box.left < b.box.right && b.box.left < a.box.right && a.box.top < b.box.bottom && b.box.top < a.box.bottom)
        .map((b) => `${a.text} / ${b.text}`))
    }))
    expect(overlaps, range).toEqual([])
  }
})

const streetTable = (page: Page) => page.getByRole('table', { name: /^Streets with the most severe collisions/ })
const rankedFor = (data: Awaited<ReturnType<typeof severe>>, mode: 'walking' | 'biking' | 'motor' | null) => data.corridors
  .map((row) => ({ name: row.name, count: mode ? row.severe[mode] : total(row.severe), miles: row.miles, perMile: row.perMile[mode ?? 'all'] }))
  .filter((row) => row.count > 0)
  .sort((a, b) => b.count - a.count || (a.name < b.name ? -1 : 1))
  .slice(0, 15)

test('darkness by month shows the published counts and labels its years', async ({ page, request }) => {
  const data = await severe(request, 2021, 2025)
  await page.goto('/severe?start=2021&end=2025')
  await expect(page.getByRole('heading', { level: 2, name: '72% of severe collisions in December happened after dark, and 24% in May' })).toBeVisible()
  await expect(page.getByText('All modes · 2021–2025').nth(1)).toBeVisible()
  expect(total(data.months[11]!.dark)).toBe(68)
  const card = page.locator('section', { has: page.getByRole('heading', { level: 2, name: /happened after dark/ }) })
  await expect(card.getByText('89 collisions have an unknown light condition and are outlined but not counted in the percentages.')).toBeVisible()
  await card.getByText('Show data table').click()
  const table = card.getByRole('table', { name: /^Severe collisions by month and light condition/ })
  const rows = await table.locator('tbody tr').evaluateAll((items) => items.map((row) => [...row.querySelectorAll('td')].map((cell) => cell.textContent)))
  expect(rows).toEqual(data.months.map((month) => {
    const known = total(month.dark) + total(month.twilight) + total(month.daylight)
    return [total(month.dark), total(month.twilight), total(month.daylight), total(month.unknown)].map((count) => count.toLocaleString('en-US')).concat(`${Math.round((total(month.dark) / known) * 100)}%`)
  }))
})

test('darkness card names the years it uses when a partial year is selected', async ({ page }) => {
  await page.goto('/severe?start=2015&end=2026')
  await expect(page.getByText('All modes · 2015–2025').first()).toBeVisible()
  await expect(page.getByText('Partial years are left out so months compare fairly.')).toBeVisible()
})

test('a partial year alone has no darkness comparison', async ({ page }) => {
  await page.goto('/severe?start=2026&end=2026')
  await expect(page.getByRole('heading', { level: 2, name: 'No complete year selected' })).toBeVisible()
  await expect(page.getByText('2026 has data to Aug 31, so its months cannot be compared. Add an earlier year to see darkness by month.')).toBeVisible()
  await expect(streetTable(page)).toBeVisible()
})

test('streets follow the mode filter and the table matches the release', async ({ page, request }) => {
  const data = await severe(request, 2021, 2025)
  await page.goto('/severe?start=2021&end=2025')
  await expect(page.getByRole('heading', { level: 2, name: 'Rainier Ave S and Aurora Ave N stand apart, with 74 and 70' })).toBeVisible()
  for (const mode of [null, 'walking', 'biking', 'motor'] as const) {
    if (mode) await page.locator('label', { hasText: new RegExp(`^${{ walking: 'Walking', biking: 'Biking', motor: 'Motor vehicle only' }[mode]}$`) }).click()
    const expected = rankedFor(data, mode)
    const read = async () => (await streetTable(page).locator('tbody tr').evaluateAll((items) => items.map((row) => [...row.querySelectorAll('td')].slice(1).map((cell) => cell.textContent?.replace('Not calculated', '').replace('—', '').trim() ?? ''))))
    await expect.poll(read, mode ?? 'all').toEqual(expected.map((row) => [row.count.toLocaleString('en-US'), row.miles.toFixed(1), row.perMile === null ? '' : row.perMile.toFixed(1)]))
  }
})

test('2021 to 2025 street and street type figures', async ({ page }) => {
  await page.goto('/severe?start=2021&end=2025')
  const streets = streetTable(page)
  await expect(streets.getByRole('row', { name: /^Rainier Ave S/ })).toContainText('74')
  await expect(streets.getByRole('row', { name: /^Rainier Ave S/ })).toContainText('8.0')
  await expect(streets.getByRole('row', { name: /^Rainier Ave S/ })).toContainText('9.2')
  const divided = streets.getByRole('row', { name: /^M L King Jr Way S/ })
  for (const figure of ['38', '6.8', '5.6']) await expect(divided).toContainText(figure)
  await expect(streets.getByRole('row', { name: /^4th Ave S/ })).toContainText('35')
  await expect(streets.getByRole('row', { name: /^5th Ave\b/ })).toContainText('13.8')
  await expect(page.getByRole('heading', { level: 2, name: 'Principal arterials are 10% of street miles and 50% of severe collisions' })).toBeVisible()
  const card = page.locator('section', { has: page.getByRole('heading', { level: 2, name: /^Principal arterials/ }) })
  await card.getByText('Show data table').click()
  const types = card.getByRole('table', { name: /^Street miles and severe collisions by street type/ })
  await expect(types.getByRole('row', { name: /^Principal arterial/ })).toContainText('9.5%')
  await expect(types.getByRole('row', { name: /^Principal arterial/ })).toContainText('50.5%')
  await expect(types.getByRole('row', { name: /^Highway or freeway/ })).toContainText('0.4%')
  const speed = card.getByRole('table', { name: /posted speed limit/ })
  const speeds = await speed.locator('tbody tr').evaluateAll((items) => items.map((row) => [...row.querySelectorAll('th, td')].map((cell) => cell.textContent)))
  expect(speeds).toEqual([['20 mph', '1,291', '206', '0.2'], ['25 mph', '421', '799', '1.9'], ['30 mph', '69', '146', '2.1'], ['35 mph', '13', '68', '5.3'], ['40 mph or more', '87', '46', '0.5'], ['Not recorded', '20', '3', '—Not calculated']])
  await expect(card.getByText('1 collision could not be matched to a street and is left out.')).toBeVisible()
  await expect(card.getByText('does not mean a higher risk per trip')).toBeVisible()
})

test('a single biking year makes no ranking claim', async ({ page }) => {
  await page.goto('/severe?start=2025&end=2025&mode=biking')
  await expect(page.getByRole('heading', { level: 2, name: '38 severe collisions involving people biking' })).toBeVisible()
  await expect(page.getByRole('heading', { level: 2, name: 'Too few collisions in most months to compare them' })).toBeVisible()
  await expect(streetTable(page).locator('tbody tr').first()).toContainText('2nd Ave')
})

test('the High Injury Network can be hidden, and the page works without it', async ({ page }) => {
  await page.goto('/severe?start=2021&end=2025')
  const toggle = page.getByRole('checkbox', { name: 'Show High Injury Network' })
  await expect(toggle).toBeChecked()
  expect((await toggle.evaluate((input) => input.closest('label')?.getBoundingClientRect().height ?? 0))).toBeGreaterThanOrEqual(44)
  await expect(page.getByText('High Injury Network 2026')).toBeVisible()
  let shown = ''
  await expect.poll(async () => {
    shown = (await readMap(page)).image
    return mapMatches(page, shown)
  }).toBe(true)
  await toggle.uncheck()
  await expect.poll(() => mapDiffers(page, shown)).toBe(true)
  await toggle.check()
  await expect.poll(() => mapMatches(page, shown)).toBe(true)
})

for (const [label, hide] of [['absent from the release', 'manifest'], ['failing to load', 'request']] as const) {
  test(`the High Injury Network control is hidden when the file is ${label}`, async ({ page }) => {
    if (hide === 'manifest') {
      await page.route('**/data/current.json', async (route) => {
        const response = await route.fetch()
        const release = await response.json()
        delete release.files['high-injury-network.geojson']
        await route.fulfill({ response, json: release })
      })
    } else {
      await page.route('**/high-injury-network.geojson', (route) => route.abort())
    }
    await page.goto('/severe?start=2021&end=2025')
    await expect(page.getByRole('heading', { level: 2, name: /stand apart/ })).toBeVisible()
    await settledMap(page)
    await expect(page.getByRole('checkbox', { name: 'Show High Injury Network' })).toHaveCount(0)
    await expect(page.getByText('High Injury Network 2026')).toHaveCount(0)
    await expect(page.getByText('Severe collision', { exact: true })).toBeVisible()
    await expect(streetTable(page).locator('tbody tr')).toHaveCount(15)
  })
}

test('the ranked table renders without the map code', async ({ page }) => {
  let blocked = 0
  await page.route(/maps-.*\.js/, (route) => { blocked += 1; return route.abort() })
  await page.goto('/severe?start=2021&end=2025')
  // The app reloads once after a failed download. The page has to survive the second failure.
  await expect.poll(() => blocked).toBeGreaterThanOrEqual(2)
  await expect(page.getByText('The map could not load.')).toBeVisible()
  await expect(page.getByRole('heading', { level: 2, name: /stand apart/ })).toBeVisible()
  await expect(streetTable(page).locator('tbody tr')).toHaveCount(15)
})

test('new charts have no overlapping labels and no horizontal overflow', async ({ page }) => {
  for (const range of ['start=2025&end=2025', 'start=2021&end=2025', 'start=2015&end=2026', 'start=2015&end=2025']) {
    await page.goto(`/severe?${range}`)
    await expect(streetTable(page)).toBeVisible()
    const boxes = await page.evaluate(() => {
      const charts = [...document.querySelectorAll('[role="img"]')].filter((chart) => /^(Severe collisions by month and light|Share of street miles)/.test(chart.getAttribute('aria-label') ?? ''))
      return charts.map((chart) => [...chart.querySelectorAll('span, b')]
        .filter((node) => node.children.length === 0 && node.textContent?.trim())
        .map((node) => ({ text: node.textContent, box: node.getBoundingClientRect().toJSON() })))
    })
    expect(boxes.length, range).toBe(2)
    for (const labels of boxes) {
      const overlaps = labels.flatMap((a, index) => labels.slice(index + 1)
        .filter((b) => a.box.left < b.box.right && b.box.left < a.box.right && a.box.top < b.box.bottom && b.box.top < a.box.bottom)
        .map((b) => `${a.text} / ${b.text}`))
      expect(overlaps, range).toEqual([])
    }
    expect(await noOverflow(page), range).toBe(true)
  }
})

test('the streets and street type cards pass accessibility checks with a mode selected', async ({ page }) => {
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme })
    await page.goto('/severe?start=2021&end=2025&mode=walking')
    await settledMap(page)
    const result = await new AxeBuilder({ page }).analyze()
    expect(result.violations.map((item) => `${scheme} ${item.id}`)).toEqual([])
  }
})

test('changing the mode moves the street type bars, changing years does not, and reduced motion stops both', async ({ page }) => {
  await page.goto('/severe?start=2021&end=2025')
  const chart = page.getByRole('img', { name: /^Share of street miles/ })
  await expect(chart).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0)
  await page.evaluate(() => {
    const moved: string[] = []
    Object.assign(window, { moved })
    document.addEventListener('transitionrun', (event) => {
      if ((event.target as Element).closest('[aria-label^="Share of street miles"]')) moved.push(event.propertyName)
    })
  })
  const moved = () => page.evaluate(() => (window as unknown as { moved: string[] }).moved.splice(0))
  await page.locator('label', { has: page.getByRole('radio', { name: 'Walking' }) }).click()
  await expect.poll(moved).toContain('transform')
  await page.waitForTimeout(400)
  await moved()
  await page.getByRole('slider', { name: 'Start year' }).focus()
  await page.keyboard.press('ArrowLeft')
  await expect(page).toHaveURL(/start=2020/)
  await expect(page.getByText(/collisions from 2020 to 2025/)).toBeVisible()
  await page.waitForTimeout(300)
  expect(await moved()).toEqual([])
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.locator('label', { has: page.getByRole('radio', { name: 'Biking' }) }).click()
  await page.waitForTimeout(300)
  expect(await moved()).toEqual([])
})

test('deaths, the mode total and the averaged trend come from the release', async ({ page, request }) => {
  const data = await severe(request, 2021, 2025)
  await page.goto('/severe?start=2021&end=2025&mode=biking')
  await expect(page.getByText(`147 severe collisions are counted as biking, ${data.fatal.biking} of them fatal.`)).toBeVisible()
  await expect(page.getByRole('status').filter({ hasText: 'People biking, 2021–2025: 147 severe collisions.' })).toHaveCount(1)
  await page.getByText('Show data table').first().click()
  const shares = page.getByRole('table', { name: /^Share of all, severe and fatal collisions by mode/ })
  expect(await shares.locator('tbody tr td:nth-last-child(2)').allTextContents()).toEqual([data.fatal.walking, data.fatal.biking, data.fatal.motor].map(String))
  await expect(page.getByRole('heading', { level: 2, name: 'Roosevelt Way NE has the most, with 7' })).toBeVisible()
  await expect(page.getByText('Counts this small can change the order from year to year.')).toBeVisible()
  await page.goto('/severe?start=2015&end=2026')
  await expect(page.getByRole('heading', { level: 2, name: /^Severe collisions rose 41% while minor-crash records fell/ })).toBeVisible()
  await expect(page.getByText('Compares the yearly average for 2015–2017 with 2023–2025.')).toBeVisible()
})

test('streets sort by per mile and back, from the keyboard', async ({ page }) => {
  await page.goto('/severe?start=2021&end=2025')
  const first = streetTable(page).locator('tbody tr').first()
  await expect(first).toContainText('Rainier Ave S')
  const button = page.getByRole('button', { name: 'Sort by per mile' })
  expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(44)
  await button.focus()
  await page.keyboard.press('Enter')
  await expect(first).toContainText('5th Ave')
  await expect(streetTable(page).getByRole('columnheader', { name: /per mile/i })).toHaveAttribute('aria-sort', 'descending')
  const crossed = await streetTable(page).locator('thead').evaluate((head) => {
    const boxes = [...head.querySelectorAll('th')].slice(2).map((cell) => { const range = document.createRange(); range.selectNodeContents(cell); return range.getBoundingClientRect() })
    return boxes.slice(1).filter((box, index) => box.left < boxes[index]!.right).length
  })
  expect(crossed).toBe(0)
  await page.getByRole('button', { name: 'Sort by severe' }).click()
  await expect(first).toContainText('Rainier Ave S')
})

test('pages that show mean severity explain what raises it', async ({ page }) => {
  const caveat = 'Mean severity also rises when fewer minor crashes are recorded'
  await page.goto('/neighborhoods?start=2021&end=2025')
  const details = page.locator('#neighborhood-details')
  await details.waitFor()
  if (await details.getAttribute('open') === null) await details.locator(':scope > summary').click()
  await page.getByText('About these measures').click()
  await expect(page.getByText(caveat)).toBeVisible()
  await page.goto('/citywide?start=2021&end=2025')
  await page.getByText('More collision measures').click()
  await expect(page.getByText(caveat)).toBeVisible()
})

test('the page has no severity colors', async ({ page }) => {
  await page.goto('/severe')
  await settledMap(page)
  await expect(page.getByRole('region', { name: /^Severity ramp/ })).toHaveCount(0)
  expect((await readMap(page)).rampPixels).toBe(0)
})

test('open data tables never make a small phone scroll sideways', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 })
  await page.goto('/severe')
  await expect(streetTable(page)).toBeVisible()
  for (const summary of await page.getByText('Show data table').all()) await summary.click()
  await expect(page.getByRole('group', { name: 'Data table' })).toHaveCount(4)
  expect(await noOverflow(page)).toBe(true)
  const { violations } = await new AxeBuilder({ page }).analyze()
  expect(violations.map((item) => item.id)).toEqual([])
})

test('the first card keeps its height when the range drops from seven years to six', async ({ page }) => {
  await page.goto('/severe?start=2019&end=2025')
  await expect(streetTable(page)).toBeVisible()
  const top = () => page.locator('main fieldset').evaluate((element) => Math.round(element.getBoundingClientRect().top + scrollY))
  const before = await top()
  await page.getByRole('slider', { name: 'Start year' }).press('ArrowRight')
  await expect(streetTable(page)).toHaveAccessibleName(/2020–2025/)
  expect(await top()).toBe(before)
})

test('partial-year labels stay inside the trend chart', async ({ page }) => {
  for (const width of [320, 1440]) {
    await page.setViewportSize({ width, height: 900 })
    await page.goto('/severe?start=2015&end=2026')
    const labels = page.locator('svg tspan', { hasText: 'to Aug 31' })
    await expect(labels).toHaveCount(2)
    expect(await labels.evaluateAll((items) => items.every((item) => item.getBoundingClientRect().right <= item.closest('svg')!.getBoundingClientRect().right))).toBe(true)
  }
})

test('bars stay visible in forced colors', async ({ page }) => {
  await page.emulateMedia({ forcedColors: 'active' })
  await page.goto('/severe?start=2021&end=2025')
  await expect(streetTable(page)).toBeVisible()
  const canvas = await page.evaluate(() => {
    const probe = document.body.appendChild(document.createElement('div'))
    probe.style.background = 'Canvas'
    return getComputedStyle(probe).backgroundColor
  })
  const fills = await page.locator('main section i[style]').evaluateAll((items) => items.map((item) => getComputedStyle(item)).filter((style) => style.backgroundImage === 'none').map((style) => style.backgroundColor))
  expect(fills.length).toBeGreaterThan(40)
  expect(fills.filter((fill) => fill === canvas)).toEqual([])
})

test('the trend chart follows the forced palette, not the app theme', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('scd-theme', 'dark'))
  await page.emulateMedia({ forcedColors: 'active', colorScheme: 'light' })
  await page.goto('/severe?start=2015&end=2025')
  const charts = page.getByRole('img', { name: /^Two line charts per year/ })
  await expect(charts.locator('svg text').first()).toBeVisible()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  const colors = await charts.evaluate((chart) => [...chart.querySelectorAll('svg text, svg path')].map((item) => { const style = getComputedStyle(item); return item.tagName === 'path' ? style.stroke : style.fill }))
  expect([...new Set(colors)]).toEqual(['rgb(0, 0, 0)'])
})
