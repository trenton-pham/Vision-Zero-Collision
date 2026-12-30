import { defineConfig, devices } from '@playwright/test'

export default defineConfig({
  testDir: './tests/e2e',
  outputDir: './test-results',
  timeout: 30_000,
  expect: { timeout: 8_000 },
  // CI shards then split by test, not by file. One worker still runs them one at a time.
  fullyParallel: true,
  workers: 1,
  reporter: [['list']],
  use: {
    // Linux smooths text with colored edges, which the test for a colorless hero would count.
    launchOptions: { args: ['--disable-lcd-text'] },
    baseURL: 'http://127.0.0.1:4173',
    trace: 'retain-on-failure',
  },
  webServer: {
    command: 'wrangler dev --local --port 4173 --config ../wrangler.jsonc',
    url: 'http://127.0.0.1:4173/data/current.json',
    reuseExistingServer: false,
    timeout: 120_000,
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 1000 } } },
    { name: 'mobile', use: { ...devices['iPhone 13'], browserName: 'chromium', viewport: { width: 390, height: 844 } } },
  ],
})
