import type { D1Database, IncomingRequestCfProperties, RateLimit } from '@cloudflare/workers-types';
import { Hono } from 'hono';
import { eventSchema } from '../../../packages/shared/contracts';
import { boundedJson } from '../../http';
import { trafficCategories } from './traffic';

interface Env {
  DB: D1Database;
  CLIENT_LIMIT: RateLimit;
  GLOBAL_LIMIT: RateLimit;
  PORTFOLIO_ORIGIN: string;
  COLLECTOR_ENABLED: string;
}

const app = new Hono<{ Bindings: Env }>();
const active = 'EXISTS (SELECT 1 FROM settings WHERE id = 1 AND collection_enabled = 1)';
const hourly = `INSERT INTO analytics_hourly (bucket, event, page, count) SELECT ?, ?, ?, 1 WHERE ${active}
  ON CONFLICT (bucket, event, page) DO UPDATE SET count = count + 1`;
const daily = `INSERT INTO analytics_daily (day, event, page, count) SELECT ?, ?, ?, 1 WHERE ${active}
  ON CONFLICT (day, event, page) DO UPDATE SET count = count + 1`;
const traffic = `INSERT INTO traffic_daily (day, dimension, category, count) SELECT ?, ?, ?, 1 WHERE ${active}
  ON CONFLICT (day, dimension, category) DO UPDATE SET count = count + 1`;

app.use('*', async (c, next) => {
  const origin = c.req.header('Origin');
  c.header('Cache-Control', 'no-store');
  c.header('X-Content-Type-Options', 'nosniff');
  c.header('Vary', 'Origin');
  if (c.req.path === '/v1/events' && origin && origin === c.env.PORTFOLIO_ORIGIN) {
    c.header('Access-Control-Allow-Origin', origin);
  }
  await next();
});

app.options('/v1/events', (c) => {
  if (c.req.header('Origin') !== c.env.PORTFOLIO_ORIGIN || c.req.header('Access-Control-Request-Method') !== 'POST') {
    return c.json({ error: 'origin_or_method_denied' }, 403);
  }
  c.header('Access-Control-Allow-Methods', 'POST');
  c.header('Access-Control-Allow-Headers', 'Content-Type');
  c.header('Access-Control-Max-Age', '600');
  c.header('Vary', 'Origin, Access-Control-Request-Method, Access-Control-Request-Headers');
  return c.body(null, 204);
});

app.post('/v1/events', async (c) => {
  const origin = c.req.header('Origin');
  if (!origin || origin !== c.env.PORTFOLIO_ORIGIN) return c.json({ error: 'origin_denied' }, 403);
  if (c.env.COLLECTOR_ENABLED !== 'true') return c.body(null, 204);
  const mime = c.req.header('Content-Type')?.split(';', 1)[0].trim().toLowerCase();
  if (mime !== 'application/json' && mime !== 'text/plain') return c.json({ error: 'unsupported_media_type' }, 415);

  const ip = c.req.header('CF-Connecting-IP') || 'unknown';
  const client = await c.env.CLIENT_LIMIT.limit({ key: ip });
  const global = client.success && (await c.env.GLOBAL_LIMIT.limit({ key: 'collector' })).success;
  if (!client.success || !global) {
    c.header('Retry-After', '60');
    return c.json({ error: 'rate_limited' }, 429);
  }

  const payload = await boundedJson(c.req.raw, 384);
  if ('error' in payload) return c.json({ error: payload.error }, payload.error === 'payload_too_large' ? 413 : 400);
  const valid = eventSchema.safeParse(payload.value);
  if (!valid.success || new URL(c.req.url).search) return c.json({ error: 'invalid_event' }, 400);
  const { event, page } = valid.data;
  const now = new Date().toISOString();
  const day = now.slice(0, 10);
  const bucket = `${now.slice(0, 13)}:00:00Z`;
  const statements = [c.env.DB.prepare(hourly).bind(bucket, event, page), c.env.DB.prepare(daily).bind(day, event, page)];
  if (event === 'page_view') {
    const request = c.req.raw as Request & { cf?: IncomingRequestCfProperties };
    const categories = { ...trafficCategories(c.req.header('User-Agent') ?? '', request.cf?.country), source: valid.data.source };
    for (const [dimension, category] of Object.entries(categories)) {
      statements.push(c.env.DB.prepare(traffic).bind(day, dimension, category));
    }
  }
  await c.env.DB.batch(statements);
  return c.body(null, 204);
});

app.notFound((c) => c.json({ error: 'not_found' }, 404));
app.onError((_error, c) => c.json({ error: 'collector_unavailable' }, 503));
export default app;
