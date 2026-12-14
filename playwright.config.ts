import { defineConfig, devices } from '@playwright/test'

const isPerformanceTest = process.env.PERFORMANCE_TEST === 'true'

/**
 * Browser tests, against the built dist/ served by scripts/nightland/serveDist.mjs on :3000 by default (E2E_BASE_URL to point elsewhere, e.g. the
 * dev server). The runner is outside the browser: a page that freezes still fails the test on its timeout, with a screenshot and a
 * trace (Cypress ran inside the page and just hung until the CI step limit).
 */
export default defineConfig({
  testDir: './e2e',
  testMatch: isPerformanceTest ? 'benchmark.spec.ts' : 'nightland.spec.ts',
  timeout: isPerformanceTest ? 240_000 : 90_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  workers: 1,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI && !isPerformanceTest ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  outputDir: 'test-results',
  use: {
    baseURL: process.env.E2E_BASE_URL ?? 'http://127.0.0.1:3000',
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
    video: 'off',
    viewport: { width: 1280, height: 720 },
  },
  // the whole path the player takes, on this machine: a stand-in game server (minecraft-protocol, offline, behind a PROXY protocol
  // reader, like Purpur with proxies.proxy-protocol), our WebSocket proxy, and the built dist/ served like nginx does (/ws, /rp)
  webServer: process.env.E2E_BASE_URL
    ? undefined
    : [
      {
        command: 'node scripts/nightland/testGameServer.mjs --port 25566',
        port: 25_566,
        reuseExistingServer: !process.env.CI,
        timeout: 60_000,
      },
      {
        command: 'node proxy/src/index.js',
        url: 'http://127.0.0.1:8080/healthz',
        env: {
          MC_SERVER_HOST: 'nightland.pl',
          MC_SERVER_PORT: '25565',
          MC_BACKEND_HOST: '127.0.0.1',
          MC_BACKEND_PORT: '25566',
          CONN_RATE_PER_MIN: '100',
          // the stand-in server's resource packs are on http://127.0.0.1:<port>: /rp may download them (a host without CORS)
          RESOURCE_PACK_ALLOWED_HOSTS: '127.0.0.1',
          RESOURCE_PACK_ALLOW_HTTP: 'true',
        },
        reuseExistingServer: !process.env.CI,
        timeout: 30_000,
      },
      {
        command: 'node scripts/nightland/serveDist.mjs 3000',
        url: 'http://127.0.0.1:3000',
        reuseExistingServer: !process.env.CI,
        timeout: 30_000,
      },
    ],
  projects: [
    {
      name: 'chromium',
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 1280, height: 720 },
        // PW_CHROMIUM_PATH: a Chromium that is already installed, when it is not the build this @playwright/test version expects
        launchOptions: { args: ['--enable-precise-memory-info', '--enable-unsafe-swiftshader'], executablePath: process.env.PW_CHROMIUM_PATH || undefined },
      },
    },
  ],
})
