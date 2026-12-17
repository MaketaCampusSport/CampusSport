import { defineConfig, devices } from '@playwright/test';

// Browser compatibility and regression smoke tests (lab categories 2.1.6 and 2.1.7).
// They run against `npm run dev:mock` (MSW in the browser), so no backend is needed.
// JUNIT_FILE is set by scripts/testiny.mjs to collect results for Testiny.
const junitFile = process.env.JUNIT_FILE;
const port = Number(process.env.E2E_PORT ?? 5173);

export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: junitFile ? [['list'], ['junit', { outputFile: junitFile }]] : 'list',
  use: {
    baseURL: `http://127.0.0.1:${port}`,
    locale: 'ro-RO',
    timezoneId: 'Europe/Bucharest',
    trace: 'retain-on-failure',
  },
  webServer: {
    command: `npm run dev:mock -- --port ${port}`,
    url: `http://127.0.0.1:${port}/login`,
    reuseExistingServer: !process.env.CI,
    timeout: 60_000,
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    { name: 'firefox', use: { ...devices['Desktop Firefox'] } },
    { name: 'webkit', use: { ...devices['Desktop Safari'] } },
    { name: 'mobile-chrome', use: { ...devices['Pixel 7'] } },
    { name: 'mobile-safari', use: { ...devices['iPhone 14'] } },
  ],
});
