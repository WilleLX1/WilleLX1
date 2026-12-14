import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import type { D1Database } from '@cloudflare/workers-types';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { eventSchema } from '../../packages/shared/contracts';
import { referrerSource } from '../../packages/shared/telemetry';
import collector from '../../workers/collector/src/index';
import { createAdmin, type AdminEnv } from '../../workers/admin/src/app';
import { dateRange, getOverview, getTraffic, purgeExpired } from '../../workers/admin/src/data';

// Use SQLite's actual constraints and UPSERT statements in unit tests. Wrangler integration is tested in Playwright.
function d1Fixture() {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(readFileSync(new URL('../../database/migrations/0001_analytics.sql', import.meta.url), 'utf8'));
  type Value = string | number | null;
  function prepare(sql: string) {
    const statement = sqlite.prepare(sql);
    const bind = (...values: Value[]) => ({
      first: () => statement.get(...values),
      all: () => ({ results: statement.all(...values), success: true }),
    });
    return { bind, ...bind() };
  }
  const binding = {
    prepare,
    batch(statements: ReturnType<typeof prepare>[]) {
      sqlite.exec('BEGIN');
      try {
        const results = statements.map((statement) => statement.all());
        sqlite.exec('COMMIT');
        return results;
      } catch (error) {
        sqlite.exec('ROLLBACK');
        throw error;
      }
    },
  } as unknown as D1Database;
  return { sqlite, binding };
}

const origin = 'https://willelx1.github.io';
const env = { PORTFOLIO_ORIGIN: origin, COLLECTOR_ENABLED: 'true' };
const valid = { event: 'page_view', page: 'projects/blackwire', source: 'github' };

describe('analytics ingestion and reports', () => {
  let fixture: ReturnType<typeof d1Fixture>;
  beforeEach(() => { fixture = d1Fixture(); });
  afterEach(() => fixture.sqlite.close());

  it('normalizes sources and accepts only known events, pages, and properties', () => {
    expect(referrerSource('https://www.google.se/search?q=private', origin)).toBe('search');
    expect(referrerSource('https://github.com.evil.example/path', origin)).toBe('other');
    expect(referrerSource(`${origin}/WilleLX1/projects/`, origin)).toBe('direct');
    expect(eventSchema.safeParse(valid).success).toBe(true);
    for (const input of [{ ...valid, url: 'https://example.test/?q=private' }, { ...valid, page: 'projects/unknown' }, { ...valid, source: 'example.test' }]) {
      expect(eventSchema.safeParse(input).success).toBe(false);
    }
  });

  it('rejects unauthorized origins and oversized requests, then aggregates only accepted events', async () => {
    const ok = { limit: vi.fn().mockResolvedValue({ success: true }) };
    const bindings = { ...env, DB: fixture.binding, CLIENT_LIMIT: ok, GLOBAL_LIMIT: ok };
    const send = (body: string, from = origin) => collector.request('/v1/events', {
      method: 'POST', headers: { Origin: from, 'Content-Type': 'text/plain', 'User-Agent': 'Firefox/123 Windows' }, body,
    }, bindings);
    expect((await send('{}', 'https://example.test')).status).toBe(403);
    expect((await send('x'.repeat(385))).status).toBe(413);
    expect((await send('{broken')).status).toBe(400);
    for (let count = 0; count < 3; count++) expect((await send(JSON.stringify(valid))).status).toBe(204);
    const range = dateRange({})!;
    const report = await getOverview(fixture.binding, range, 'day');
    expect(report.totals).toEqual({ page_view: 3, github_click: 0, cv_click: 0 });
    const traffic = await getTraffic(fixture.binding, range);
    expect(traffic.dimensions.source).toEqual([{ category: 'github', count: 3 }]);
    expect(traffic.dimensions.browser).toEqual([{ category: 'Firefox', count: 3 }]);
    expect(fixture.sqlite.prepare('SELECT COUNT(*) AS rows FROM traffic_daily').get()?.rows).toBe(5);
    expect((await collector.request('/api/v1/overview', {}, bindings)).status).toBe(404);
    fixture.sqlite.exec('UPDATE settings SET collection_enabled = 0');
    await send(JSON.stringify(valid));
    expect((await getOverview(fixture.binding, range, 'day')).totals.page_view).toBe(3);
    ok.limit.mockResolvedValue({ success: false });
    expect((await send(JSON.stringify(valid))).status).toBe(429);
  });

  it('retains hourly and daily data on their own schedules and suppresses small categories', async () => {
    fixture.sqlite.exec(`
      INSERT INTO analytics_hourly VALUES ('2026-03-10T12:00:00Z', 'page_view', 'home', 4);
      INSERT INTO analytics_daily VALUES ('2026-03-10', 'page_view', 'home', 4);
      INSERT INTO analytics_daily VALUES ('2025-01-01', 'page_view', 'home', 1);
      INSERT INTO traffic_daily VALUES ('2026-03-10', 'source', 'github', 3), ('2026-03-10', 'source', 'direct', 1);
    `);
    const now = new Date('2026-04-10T12:00:00Z');
    await purgeExpired(fixture.binding, now);
    expect(fixture.sqlite.prepare('SELECT bucket FROM analytics_hourly').all()).toEqual([]);
    expect(fixture.sqlite.prepare('SELECT day FROM analytics_daily').all().map(({ day }) => day)).toEqual(['2026-03-10']);
    const range = dateRange({ start: '2026-03-10', end: '2026-03-10' }, now)!;
    expect((await getTraffic(fixture.binding, range)).dimensions.source).toEqual([{ category: 'github', count: 3 }]);
    expect((await getOverview(fixture.binding, range, 'hour', now)).series.every(({ count }) => count === null)).toBe(true);
    expect(dateRange({ start: '2025-01-01', end: '2026-04-10' }, now)).toBeNull();
  });

  it('requires same-origin mutation headers and explicit purge confirmation', async () => {
    const app = createAdmin(async () => true);
    const env = { DB: fixture.binding } as AdminEnv;
    const endpoint = 'https://admin.example.test/api/v1/data';
    const headers = { 'Content-Type': 'application/json', 'X-Analytics-Action': 'settings', Origin: 'https://admin.example.test' };
    fixture.sqlite.exec("INSERT INTO analytics_daily VALUES ('2026-03-10', 'page_view', 'home', 4)");
    expect((await app.request(endpoint, { method: 'DELETE', headers: { ...headers, Origin: 'https://out.example.test' }, body: '{"confirm":"DELETE"}' }, env)).status).toBe(403);
    expect((await app.request(endpoint, { method: 'DELETE', headers, body: '{"confirm":"NO"}' }, env)).status).toBe(400);
    expect((await app.request(endpoint, { method: 'DELETE', headers, body: '{"confirm":"DELETE"}' }, env)).status).toBe(204);
    expect(fixture.sqlite.prepare('SELECT * FROM analytics_daily').all()).toEqual([]);
  });
});
