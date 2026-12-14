import type { D1Database } from '@cloudflare/workers-types';
import { Hono, type Context } from 'hono';
import type { z } from 'zod';
import { activityQuery, overviewQuery, projectsQuery, settingsSchema, trafficQuery } from '../../../packages/shared/contracts';
import { boundedJson } from '../../http';
import { verifyAccess, type AccessConfig } from './access';
import { dateRange, eraseAnalytics, getActivity, getOverview, getProjects, getSettings, getTraffic, purgeExpired } from './data';

export interface AdminEnv extends AccessConfig {
  DB: D1Database;
  ASSETS: { fetch(request: Request): Promise<Response> };
}

function parseQuery<T extends z.ZodType>(request: Request, schema: T): z.output<T> | null {
  const search = new URL(request.url).searchParams;
  const entries = [...search];
  if (entries.length > 6 || new Set(search.keys()).size !== entries.length) return null;
  const values = schema.safeParse(Object.fromEntries(entries));
  return values.success ? values.data : null;
}

const securityHeaders = {
  'Cache-Control': 'private, no-store',
  'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
  'X-Frame-Options': 'DENY',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'X-Robots-Tag': 'noindex, nofollow',
};

function mutationAllowed(request: Request) {
  const origin = request.headers.get('Origin');
  const fetchSite = request.headers.get('Sec-Fetch-Site');
  return origin === new URL(request.url).origin
    && request.headers.get('X-Analytics-Action') === 'settings'
    && (!fetchSite || fetchSite === 'same-origin')
    && request.headers.get('Content-Type')?.split(';', 1)[0].trim().toLowerCase() === 'application/json';
}

export function createAdmin(authorize = verifyAccess) {
  const app = new Hono<{ Bindings: AdminEnv }>();
  const invalidRange = { error: 'invalid_query', message: 'Choose a valid UTC date range of up to 180 days.' };

  app.use('*', async (c, next) => {
    for (const [name, value] of Object.entries(securityHeaders)) c.header(name, value);
    if (!await authorize(c.req.raw, c.env)) return c.json({ error: 'access_denied' }, 403);
    await next();
  });

  app.get('/api/v1/overview', async (c) => {
    const query = parseQuery(c.req.raw, overviewQuery);
    const range = query && dateRange(query);
    if (!query || !range) return c.json(invalidRange, 400);
    const granularity = query.granularity ?? 'day';
    if (granularity === 'hour' && Date.parse(range.end) - Date.parse(range.start) >= 7 * 86_400_000) {
      return c.json({ error: 'invalid_query', message: 'Hourly charts support up to seven UTC days.' }, 400);
    }
    return c.json(await getOverview(c.env.DB, range, granularity));
  });

  app.get('/api/v1/traffic', async (c) => {
    const query = parseQuery(c.req.raw, trafficQuery);
    const range = query && dateRange(query);
    if (!query || !range) return c.json(invalidRange, 400);
    return c.json(await getTraffic(c.env.DB, range, query.dimension));
  });

  app.get('/api/v1/projects', async (c) => {
    const query = parseQuery(c.req.raw, projectsQuery);
    const range = query && dateRange(query);
    if (!query || !range) return c.json(invalidRange, 400);
    return c.json(await getProjects(c.env.DB, range, query.sort ?? 'page_view', query.page ?? 1, query.limit ?? 15));
  });

  app.get('/api/v1/activity', async (c) => {
    const query = parseQuery(c.req.raw, activityQuery);
    const range = query && dateRange(query);
    if (!query || !range) return c.json(invalidRange, 400);
    return c.json(await getActivity(c.env.DB, range, query.page ?? 1, query.limit ?? 15));
  });

  app.get('/api/v1/settings', async (c) => c.json(await getSettings(c.env.DB)));

  app.put('/api/v1/settings', async (c) => {
    if (!mutationAllowed(c.req.raw)) return c.json({ error: 'csrf_denied' }, 403);
    const body = await boundedJson(c.req.raw, 256);
    if ('error' in body) return c.json({ error: body.error }, body.error === 'payload_too_large' ? 413 : 400);
    const settings = settingsSchema.safeParse(body.value);
    if (!settings.success) return c.json({ error: 'invalid_settings' }, 400);
    await purgeExpired(c.env.DB, new Date(), settings.data);
    return c.json(await getSettings(c.env.DB));
  });

  app.delete('/api/v1/data', async (c) => {
    if (!mutationAllowed(c.req.raw)) return c.json({ error: 'csrf_denied' }, 403);
    const body = await boundedJson(c.req.raw, 128);
    if ('error' in body) return c.json({ error: body.error }, body.error === 'payload_too_large' ? 413 : 400);
    if (typeof body.value !== 'object' || body.value === null || !('confirm' in body.value)
      || body.value.confirm !== 'DELETE' || Object.keys(body.value).length !== 1) {
      return c.json({ error: 'confirmation_required' }, 400);
    }
    await eraseAnalytics(c.env.DB);
    return c.body(null, 204);
  });

  app.all('/api/*', (c) => c.json({ error: 'not_found' }, 404));
  const assets = async (c: Context<{ Bindings: AdminEnv }>) => {
    const asset = await c.env.ASSETS.fetch(c.req.raw);
    const headers = new Headers(asset.headers);
    for (const [name, value] of Object.entries(securityHeaders)) headers.set(name, value);
    return new Response(asset.body, { status: asset.status, headers });
  };
  app.get('*', assets);
  app.onError((_error, c) => c.json({ error: 'dashboard_unavailable' }, 503));
  return app;
}
