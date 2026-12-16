import { defineConfig, devices } from '@playwright/test'

// T-51-01: opens the production build behind nginx. Run by
// scripts/ci-map-check.sh, which starts the servers; there is no webServer.
// The origin must equal the API's WEB_ORIGIN, or it refuses writes.
const origin = process.env.WEB_ORIGIN || 'http://127.0.0.1:5180'

export default defineConfig({
  testDir: './e2e/production',
  // Not blob-report/ (collected by e2e-report) and not test-results/playwright.
  outputDir: 'test-results/production',
  forbidOnly: true,
  retries: 0,
  workers: 1,
  reporter: process.env.CI ? [['list'], ['github']] : 'list',
  use: {
    ...devices['Desktop Chrome'],
    baseURL: origin,
    locale: 'en-US',
    // R-55-11: tripboard.test is not a secure context; it reaches the local server.
    launchOptions: {
      args: ['--host-resolver-rules=MAP tripboard.test 127.0.0.1'],
    },
    // sw.js must not answer or hide requests the test counts.
    serviceWorkers: 'block',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [{ name: 'production' }],
})
