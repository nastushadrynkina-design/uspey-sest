import { defineConfig, devices } from '@playwright/test';

if (process.env.CI && !process.env.SMOKE_BASE_URL) throw new Error('CI requires the actual deploy page_url in SMOKE_BASE_URL');
const baseURL = process.env.SMOKE_BASE_URL || 'https://nastushadrynkina-design.github.io/uspey-sest/';
const url = new URL(baseURL);
if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash || !url.pathname.endsWith('/')) {
  throw new Error('SMOKE_BASE_URL must be an HTTPS application URL ending in /, without credentials, query or hash');
}
if (process.env.CI && process.env.SMOKE_LEGACY_RELEASE) throw new Error('Legacy release mode is forbidden in CI');

export default defineConfig({
  testDir: './tests/smoke',
  fullyParallel: false,
  forbidOnly: true,
  retries: 0,
  workers: 1,
  timeout: 45_000,
  globalTimeout: 300_000,
  expect: { timeout: 10_000 },
  reporter: [['list', { printSteps: true }], ['html', { open: 'never' }]],
  outputDir: 'test-results/smoke',
  globalSetup: './tests/smoke/release-setup.js',
  use: {
    baseURL,
    ...devices['Desktop Chrome'],
    // Every test receives Playwright's fresh, non-persistent guest context.
    storageState: { cookies: [], origins: [] },
    serviceWorkers: 'block',
    trace: 'off',
    screenshot: 'off',
    video: 'off',
    navigationTimeout: 20_000,
    actionTimeout: 10_000,
  },
});
