import { expect, test, type Page } from '@playwright/test'
import { readMap, settledMap } from './static-helpers'

test('the page opens on the density drawing, and neither layer uses severity colors', async ({ page }) => {
  await page.goto('/citywide')
  await settledMap(page)
  await expect(page.getByRole('tab', { name: 'KDE density' })).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByRole('region', { name: /^Severity ramp/ })).toHaveCount(0)
  expect((await readMap(page)).rampPixels).toBe(0)
  await page.getByRole('tab', { name: 'Heatmap', exact: true }).click()
  await expect(page).toHaveURL(/layer=heatmap/)
  await expect(page.getByText('1 collision', { exact: true })).toBeVisible()
  expect((await readMap(page)).rampPixels).toBe(0)
  await page.reload()
  await expect(page.getByRole('tab', { name: 'Heatmap', exact: true })).toHaveAttribute('aria-selected', 'true')
})

test('the shift inset shows both averages when one is outside downtown', async ({ page }) => {
  await page.goto('/citywide?start=2018&end=2021&severity=fatal')
  const inset = page.getByRole('img', { name: /^Average collision location/ })
  await expect(inset).toBeVisible()
  const { frame, points, boundary } = await inset.evaluate((svg) => {
    const box = (element: Element) => { const { left, right, top, bottom } = element.getBoundingClientRect(); return { left, right, top, bottom } }
    return { frame: box(svg), points: [...svg.querySelectorAll('circle')].map(box), boundary: box(svg.querySelector('path[stroke-dasharray]')!) }
  })
  expect(points).toHaveLength(2)
  expect(points.some((point) => point.bottom < boundary.top)).toBe(true)
  for (const item of [...points, boundary]) {
    expect(item.left).toBeGreaterThanOrEqual(frame.left)
    expect(item.right).toBeLessThanOrEqual(frame.right)
    expect(item.top).toBeGreaterThanOrEqual(frame.top)
    expect(item.bottom).toBeLessThanOrEqual(frame.bottom)
  }
})

const layout = (page: Page) => page.locator('main').evaluate((main) => ['.maplibregl-map', 'aside', 'section:has(h2)', 'details[data-statistics-summary]']
  .flatMap((selector) => [...main.querySelectorAll(selector)].map((element) => { const { x, y, width, height } = element.getBoundingClientRect(); return [x, y + window.scrollY, width, height].map(Math.round) })))

test('the map sits beside its analysis on wide screens and above it on phones', async ({ page }) => {
  await page.goto('/citywide')
  await settledMap(page)
  const [map, figures] = await layout(page)
  if (test.info().project.name === 'desktop') expect(figures?.[0]).toBeGreaterThan((map?.[0] ?? 0) + (map?.[2] ?? 0))
  else expect(figures?.[1]).toBeGreaterThan((map?.[1] ?? 0) + (map?.[3] ?? 0))
})

for (const [name, start, next] of [['a location shift', 2015, 2016], ['no location shift', 2021, 2022]] as const) {
  test(`loading data moves nothing for years with ${name}`, async ({ page }) => {
    await page.goto(`/citywide?start=${start}&end=2025`)
    await settledMap(page)
    await page.getByText('View comparison data').click()
    const ready = await layout(page)
    let release: () => void = () => {}
    const held = new Promise<void>((resolve) => { release = resolve })
    await page.route(`**/citywide/${next}-2025/0.json`, async (route) => { await held; await route.continue() })
    await page.getByRole('slider', { name: 'Start year' }).press('ArrowRight')
    await expect(page.getByText('Updating…')).toBeVisible()
    expect(await layout(page)).toEqual(ready)
    release()
    await expect(page.getByText('Updating…')).toBeHidden()
    await expect(page.getByRole('region', { name: 'Comparison data' }).getByRole('row')).toHaveCount(2025 - next + 2)
    expect((await layout(page)).slice(0, -1).map(([x, y]) => [x, y])).toEqual(ready.slice(0, -1).map(([x, y]) => [x, y]))
  })
}

test('the page keeps its height while the map code loads', async ({ page }) => {
  let release: () => void = () => {}
  const held = new Promise<void>((resolve) => { release = resolve })
  await page.route('**/assets/CitywideMap-*.js', async (route) => { await held; await route.continue() })
  await page.goto('/citywide')
  await expect(page.getByText('Loading map')).toBeVisible()
  const top = () => page.locator('details[data-statistics-summary]').evaluate((element) => Math.round(element.getBoundingClientRect().top))
  const before = await top()
  release()
  await settledMap(page)
  expect(Math.abs(await top() - before)).toBeLessThanOrEqual(1)
})

test('a single complete year still shows on the downtown chart', async ({ page }) => {
  await page.goto('/citywide?start=2025&end=2026')
  await expect(page.getByRole('img', { name: /^Complete-year collision comparison/ }).locator('circle')).toHaveCount(2)
})

test('the active severity levels are exposed to assistive technology', async ({ page }) => {
  await page.goto('/citywide')
  await expect(page.getByRole('main')).toMatchAriaSnapshot('- text: /all levels/')
  await page.goto('/citywide?severity=fatal,injury')
  await expect(page.getByRole('main')).toMatchAriaSnapshot('- text: /2 selected/')
})

test('the empty message goes away as soon as the filter is cleared', async ({ page }) => {
  await page.goto('/citywide?start=2024&end=2024&severity=unknown')
  await expect(page.getByText('No collisions match')).toBeVisible()
  let release: () => void = () => {}
  const held = new Promise<void>((resolve) => { release = resolve })
  await page.route('**/citywide/2024-2024/0.json', async (route) => { await held; await route.continue() })
  const showAll = page.getByRole('button', { name: 'Show all levels' })
  if (!await showAll.isVisible()) await page.getByText('Severity filters', { exact: false }).click()
  await showAll.click()
  await expect(page.getByText('Updating…')).toBeVisible()
  await expect(page.getByText('No collisions match')).toHaveCount(0)
  release()
  await settledMap(page)
})

test('turning the screen while data loads does not cut off a card', async ({ page }) => {
  await page.goto('/citywide?start=2015&end=2025')
  await settledMap(page)
  await page.route('**/citywide/2016-2025/0.json', () => {})
  await page.getByRole('slider', { name: 'Start year' }).press('ArrowRight')
  await expect(page.getByText('Updating…')).toBeVisible()
  await page.setViewportSize({ width: 320, height: 800 })
  const hidden = () => page.locator('main section:has(h2)').evaluateAll((cards) => cards.map((card) => (card as HTMLElement).style.height))
  await expect.poll(async () => (await hidden()).every((height) => height === '')).toBe(true)
})
