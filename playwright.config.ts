import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './tests',
  testMatch: '**/*.spec.ts',
  timeout: 60000,
  use: { baseURL: 'http://127.0.0.1:4173', channel: process.env.PLAYWRIGHT_CHANNEL || undefined },
  webServer: { command: 'npm run build && npm run preview', url: 'http://127.0.0.1:4173', timeout: 120000, reuseExistingServer: !process.env.CI },
});
