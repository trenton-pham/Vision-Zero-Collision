import { expect, test } from '@playwright/test'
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

test('the map sits beside its analysis on wide screens, and loading data moves nothing', async ({ page }) => {
  await page.goto('/citywide?start=2015&end=2025')
  await settledMap(page)
  const layout = () => page.locator('main').evaluate((main) => ['.maplibregl-map', 'aside', 'section:has(> div > h2)', 'details[data-statistics-summary]']
    .flatMap((selector) => [...main.querySelectorAll(selector)].map((element) => { const { x, y, width, height } = element.getBoundingClientRect(); return [x, y, width, height].map(Math.round) })))
  const ready = await layout()
  const [map, figures] = ready
  if (test.info().project.name === 'desktop') expect(figures?.[0]).toBeGreaterThan((map?.[0] ?? 0) + (map?.[2] ?? 0))
  else expect(figures?.[1]).toBeGreaterThan((map?.[1] ?? 0) + (map?.[3] ?? 0))

  let release: () => void = () => {}
  const held = new Promise<void>((resolve) => { release = resolve })
  await page.route('**/citywide/2016-2025/0.json', async (route) => { await held; await route.continue() })
  await page.getByRole('slider', { name: 'Start year' }).press('ArrowRight')
  await expect(page.getByText('Updating…')).toBeVisible()
  expect(await layout()).toEqual(ready)
  release()
  await expect(page.getByText('moved this far from 2016–2019', { exact: false })).toBeVisible()
  expect(await layout()).toEqual(ready)
})

test('a single complete year still shows on the downtown chart', async ({ page }) => {
  await page.goto('/citywide?start=2025&end=2026')
  await expect(page.getByRole('img', { name: /^Complete-year collision comparison/ }).locator('circle')).toHaveCount(2)
})
