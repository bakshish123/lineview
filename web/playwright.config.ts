import { defineConfig, devices } from '@playwright/test';

/**
 * The same tests run twice: against the static build on its in-browser demo data (what
 * GitHub Pages serves), and against the Go server (SERVER_BIN, built beforehand).
 */
const serverBin = process.env.SERVER_BIN;
const launchOptions = process.env.CHROME ? { executablePath: process.env.CHROME } : {};
const chrome = { ...devices['Desktop Chrome'], launchOptions };

export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  workers: 2,
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : 'list',
  use: { trace: 'retain-on-failure' },
  projects: [
    { name: 'demo', use: { ...chrome, baseURL: 'http://localhost:4173' } },
    { name: 'demo-phone', grep: /@phone/, use: { ...devices['Pixel 7'], launchOptions, baseURL: 'http://localhost:4173' } },
    ...(serverBin ? [{ name: 'server', use: { ...chrome, baseURL: 'http://localhost:8090' } }] : []),
  ],
  webServer: [
    { command: 'npm run preview', url: 'http://localhost:4173', reuseExistingServer: !process.env.CI },
    ...(serverBin
      ? [{ command: serverBin, url: 'http://localhost:8090/healthz', env: { PORT: '8090', STATIC_DIR: 'dist' } }]
      : []),
  ],
});
