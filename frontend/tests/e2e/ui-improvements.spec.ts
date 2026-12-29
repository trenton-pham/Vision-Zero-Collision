import AxeBuilder from '@axe-core/playwright'
import { expect, test } from '@playwright/test'
import { readMap, settledMap } from './static-helpers'

test('annual tooltips show each metric once at complete and partial years', async ({ page }) => {
  await page.goto('/neighborhoods?start=2024&end=2026')
  const chart = page.getByRole('img', { name: /^Annual trend chart/ })
  await expect(chart).toBeVisible()
  const dataToggle = page.getByText('View annual chart data', { exact: true })
  await dataToggle.click()
  const expected = []
  for (const year of ['2025', '2026']) {
    const row = page.getByRole('row').filter({ has: page.getByRole('rowheader', { name: year, exact: true }) })
    const values = await row.getByRole('cell').allTextContents()
    expected.push({ year, values: values.slice(0, 2).map((value) => value.replaceAll(',', '')) })
  }
  await dataToggle.click()
  await chart.scrollIntoViewIfNeeded()
  for (const { year, values } of expected) {
    const tick = await chart.locator('.recharts-xAxis-tick-labels').getByText(year, { exact: true }).boundingBox()
    const bounds = await chart.boundingBox()
    if (!tick || !bounds) throw new Error('Annual chart has no visible year coordinates')
    await page.mouse.move(tick.x + tick.width / 2, bounds.y + bounds.height / 2)
    const tooltip = chart.locator('.recharts-default-tooltip')
    await expect(tooltip.locator('.recharts-tooltip-label')).toHaveText(year)
    await expect(tooltip.locator('.recharts-tooltip-item')).toHaveCount(2)
    await expect(tooltip.locator('.recharts-tooltip-item-name')).toHaveText(['Collisions', 'Severity burden'])
    await expect(tooltip.locator('.recharts-tooltip-item-value')).toHaveText(values)
  }
})

test('search dismisses and keeps keyboard navigation inside its scrollable results', async ({ page }) => {
  await page.goto('/neighborhoods')
  const picker = page.getByRole('combobox', { name: 'Neighborhood', exact: true })
  await picker.click()
  const list = page.getByRole('listbox')
  await expect(list.getByRole('option')).toHaveCount(94)
  for (let index = 0; index < 15; index += 1) await picker.press('ArrowDown')
  await expect.poll(() => picker.evaluate((input) => {
    const option = document.getElementById(input.getAttribute('aria-activedescendant') ?? '')
    const list = option?.parentElement
    if (!option || !list) return false
    const itemBounds = option.getBoundingClientRect()
    const listBounds = list.getBoundingClientRect()
    return itemBounds.top >= listBounds.top && itemBounds.bottom <= listBounds.bottom
  })).toBe(true)
  await page.getByRole('heading', { name: 'Neighborhood Explorer' }).click()
  await expect(list).toBeHidden()
  await picker.focus()
  await picker.press('Escape')
  await picker.press('Enter')
  await expect(page).not.toHaveURL(/neighborhood=/)
})

test('theme persists and repaints the density canvas without losing the selected layer', async ({ page }) => {
  await page.goto('/citywide?start=2025&end=2025')
  const theme = page.getByRole('combobox', { name: 'Appearance' })
  await theme.selectOption('dark')
  const image = async () => (await readMap(page)).image
  await settledMap(page)
  await expect(page.getByText(/^Loading citywide data/)).toBeHidden()
  const dark = await image()
  await theme.selectOption('light')
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
  await expect.poll(image).not.toBe(dark)
  await page.reload()
  await expect(theme).toHaveValue('light')
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
  await page.getByRole('tab', { name: 'Heatmap', exact: true }).focus()
  await page.keyboard.press('ArrowRight')
  await expect(page.getByRole('tab', { name: 'KDE density' })).toBeFocused()
  await expect(page.getByRole('tabpanel')).toHaveAttribute('aria-labelledby', 'kde-tab')
  await expect(page).toHaveURL(/layer=kde/)
  await expect(page.getByText(/^Loading citywide data/)).toBeHidden()
  const highKey = page.getByText('Higher density').locator('i')
  await expect(highKey).toHaveCSS('background-color', 'rgb(10, 10, 10)')
  for (const appearance of ['dark', 'light']) {
    await theme.selectOption(appearance)
    const result = await new AxeBuilder({ page }).analyze()
    expect(result.violations.filter((violation) => ['serious', 'critical'].includes(violation.impact ?? ''))).toEqual([])
  }
  await page.emulateMedia({ colorScheme: 'dark' })
  await theme.selectOption('system')
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  await page.emulateMedia({ colorScheme: 'light' })
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
})

test('mobile results stay near the controls and all layouts stay within the viewport', async ({ page }, testInfo) => {
  for (const route of ['neighborhoods', 'citywide']) {
    await page.goto(`/${route}`)
    await expect(page.locator('.maplibregl-map')).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0)
    if (testInfo.project.name === 'mobile') {
      const map = await page.locator('.maplibregl-map').boundingBox()
      expect(map?.y).toBeLessThan(750)
      if (route === 'neighborhoods') {
        const title = await page.getByRole('heading', { name: 'Seattle citywide', exact: true }).boundingBox()
        expect(title?.y).toBeLessThan(550)
      }
    }
  }
})

test('choosing a selected neighborhood removes it without refetching its context', async ({ page }) => {
  let requests = 0
  page.on('request', (request) => {
    if (request.url().endsWith('/neighborhoods/ballard.json')) requests += 1
  })
  await page.goto('/neighborhoods?neighborhood=ballard')
  const announcement = page.locator('[aria-live="polite"]')
  await expect(announcement).toContainText('Ballard statistics updated')
  const loaded = requests
  const picker = page.getByRole('combobox', { name: 'Neighborhood', exact: true })
  await picker.fill('Ballard')
  await picker.press('Enter')
  await expect(page).not.toHaveURL(/neighborhood=/)
  await expect(announcement).toContainText('Seattle citywide statistics updated')
  expect(requests).toBe(loaded)
})

for (const [path, marks, count] of [
  ['/', 'main [role="group"] button[aria-label^="Show photo"]', 6],
  ['/neighborhoods', 'main td i, main [class*="legend"] i, main [class*="legend"] li', 14],
] as const) {
  test(`chart marks and photo dots stay visible in forced colors on ${path}`, async ({ page }) => {
    await page.emulateMedia({ forcedColors: 'active' })
    await page.goto(path)
    await expect(page.locator(marks).first()).toBeVisible()
    await expect.poll(() => page.locator(marks).count()).toBeGreaterThanOrEqual(count)
    const hidden = await page.locator(marks).evaluateAll((items) => {
      const canvas = document.body.appendChild(document.createElement('div'))
      canvas.style.background = 'Canvas'
      const background = getComputedStyle(canvas).backgroundColor
      return items.filter((item) => {
        const style = getComputedStyle(item, item.tagName === 'BUTTON' ? '::before' : undefined)
        return style.backgroundImage === 'none' && [background, 'rgba(0, 0, 0, 0)'].includes(style.backgroundColor)
      }).length
    })
    expect(hidden).toBe(0)
  })
}
