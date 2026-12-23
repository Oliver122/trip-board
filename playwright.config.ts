import { defineConfig, devices } from '@playwright/test'
// @ts-expect-error plain JavaScript without types
import { ports, readEnv } from './scripts/req/env.mjs'

// The environment wins over the .env next to this file (step 66), so every
// worktree tests its own server. Without both, the ports are 5180 and 4080.
const { web: webPort, api: apiPort } = ports(
  process.env,
  readEnv(import.meta.dirname),
) as { web: number; api: number }

// Dev login signs in as Sven and flips his stored language, which every other
// spec that signs in as Sven reads. It runs alone, as a teardown after the
// browser's other specs, so the two never overlap.
const devLogin = /dev-login\.spec\.ts/

// The UI review (step 40) only runs through `pnpm ui:review`, which sets
// UI_REVIEW=1 and picks the ui-review project. No other project runs it.
const uiReviewDir = /[\\/]ui-review[\\/]/
// The production-build check (step 51) has its own config and runs in CI's
// build job against nginx; no project here may pick it up.
const productionDir = /[\\/]production[\\/]/
const outsideDev = [uiReviewDir, productionDir]
const uiReview = process.env.UI_REVIEW === '1'

export default defineConfig({
  testDir: './e2e',
  // Kept out of test-results/ itself, which a run would empty: the captures
  // in test-results/ui-review*/ must survive later runs (R-42-01).
  outputDir: 'test-results/playwright',
  snapshotPathTemplate:
    '{testDir}/{testFileName}-snapshots/{arg}-{platform}{ext}',
  fullyParallel: true,
  workers: process.env.CI ? 2 : undefined,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  // A test that only passes on retry fails the CI run (R-48-02).
  failOnFlakyTests: !!process.env.CI,
  reporter: process.env.CI ? [['blob'], ['github']] : 'list',
  use: {
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
  },
  projects: [
    {
      name: 'chromium',
      use: {
        ...devices['Desktop Chrome'],
        baseURL: `http://127.0.0.1:${webPort}`,
        locale: 'en-US',
      },
      testIgnore: [devLogin, ...outsideDev],
      teardown: 'dev-login-chromium',
    },
    {
      name: 'firefox',
      use: {
        ...devices['Desktop Firefox'],
        // Headless Firefox gets no WebGL context without a GPU, so MapLibre
        // cannot load. Headed under Xvfb gets software GL (see run-e2e-tests).
        headless: !process.env.FIREFOX_HEADED,
        baseURL: `http://127.0.0.1:${webPort}`,
        locale: 'en-US',
      },
      testIgnore: [devLogin, ...outsideDev],
      teardown: 'dev-login-firefox',
      grepInvert: /@chromium/,
    },
    {
      name: 'webkit',
      use: {
        ...devices['Desktop Safari'],
        baseURL: `http://127.0.0.1:${webPort}`,
        locale: 'en-US',
      },
      testIgnore: [devLogin, ...outsideDev],
      teardown: 'dev-login-webkit',
      grepInvert: /@chromium/,
    },
    ...(
      [
        ['chromium', 'Desktop Chrome'],
        ['firefox', 'Desktop Firefox'],
        ['webkit', 'Desktop Safari'],
      ] as const
    ).map(([browser, device]) => ({
      name: `dev-login-${browser}`,
      testMatch: devLogin,
      testIgnore: outsideDev,
      use: {
        ...devices[device],
        baseURL: `http://127.0.0.1:${webPort}`,
        locale: 'en-US',
      },
    })),
    {
      name: 'mobile',
      use: {
        ...devices['iPhone 14'],
        browserName: 'chromium',
        baseURL: `http://127.0.0.1:${webPort}`,
        locale: 'en-US',
      },
      grep: /@mobile/,
      testIgnore: outsideDev,
    },
    ...(uiReview
      ? [
          {
            name: 'ui-review',
            testMatch: /[\\/]ui-review[\\/][^\\/]+\.spec\.ts$/,
            use: {
              ...devices['Desktop Chrome'],
              baseURL: `http://127.0.0.1:${webPort}`,
              locale: 'en-US',
            },
          },
        ]
      : []),
  ],
  webServer: {
    command: 'pnpm dev:e2e',
    url: `http://127.0.0.1:${webPort}`,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
    env: { WEB_PORT: String(webPort), API_PORT: String(apiPort) },
  },
})
