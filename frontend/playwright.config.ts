import { defineConfig } from '@playwright/test';
import fs from 'fs';

const localLibDirs = [
  '/home/ser/.cache/ms-playwright-libs/usr/lib/x86_64-linux-gnu',
  '/home/ser/.cache/ms-playwright-libs/usr/lib/x86_64-linux-gnu/nss',
].filter((d) => fs.existsSync(d));

if (localLibDirs.length > 0) {
  process.env.LD_LIBRARY_PATH = [
    ...localLibDirs,
    process.env.LD_LIBRARY_PATH || '',
  ]
    .filter(Boolean)
    .join(':');
}

export default defineConfig({
  testDir: './e2e',
  timeout: 60_000,
  expect: { timeout: 15_000 },
  workers: 1,
  retries: 0,
  reporter: [['list']],
  use: {
    baseURL: 'http://localhost:3100',
    headless: true,
    viewport: { width: 1440, height: 900 },
    actionTimeout: 15_000,
  },
  webServer: [
    {
      command: 'cd ../backend && PORT=3101 DB_NAME=rental_db_refactor APP_URL=http://localhost:3101 node src/server.js',
      url: 'http://localhost:3101/api/health',
      reuseExistingServer: false,
      timeout: 30_000,
    },
    {
      command: 'npx next start -p 3100',
      url: 'http://localhost:3100/login',
      reuseExistingServer: false,
      timeout: 30_000,
    },
  ],
});

