import { defineConfig } from '@playwright/test';

const publicPreview = 'http://127.0.0.1:4322/WilleLX1/';
const d1State = `.wrangler/e2e-${process.pid}`;

export default defineConfig({
  testDir: 'tests/e2e',
  workers: 1,
  timeout: 25_000,
  use: { baseURL: publicPreview, browserName: 'chromium', channel: 'chromium', trace: 'retain-on-failure' },
  webServer: [
    {
      command: 'npm run build:website && astro preview --root website --host 127.0.0.1 --port 4322',
      env: { PAGES_URL: 'https://willelx1.github.io/WilleLX1/', PUBLIC_COLLECTOR_URL: 'https://collector.example.test/v1/events' },
      url: publicPreview,
      timeout: 90_000,
    },
    {
      command: `wrangler d1 migrations apply DB --local --config workers/collector/wrangler.json --persist-to ${d1State} && wrangler dev --config workers/collector/wrangler.json --ip 127.0.0.1 --port 8797 --persist-to ${d1State}`,
      port: 8797,
      timeout: 90_000,
    },
    {
      command: `npm run build:admin && wrangler dev --config workers/admin/wrangler.local.json --ip 127.0.0.1 --port 8798 --persist-to ${d1State}`,
      url: 'http://127.0.0.1:8798/',
      timeout: 90_000,
    },
  ],
});
