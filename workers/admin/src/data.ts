import type { D1Database } from '@cloudflare/workers-types';
import { dimensions, projectsByPage, type Dimension, type EventName } from '../../../packages/shared/contracts';
import type { Activity, ActivityRow, DateRange, Overview, ProjectReport, ProjectRow, Settings, Totals, Traffic, TrafficCategory } from '../../../packages/shared/reports';

const dayMs = 86_400_000;
const hourMs = 3_600_000;
const utcDay = (value: number | Date) => new Date(value).toISOString().slice(0, 10);
const emptyTotals = (): Totals => ({ page_view: 0, github_click: 0, cv_click: 0 });

export function dateRange(query: { start?: string; end?: string }, now = new Date()): DateRange | null {
  const today = utcDay(now);
  const end = query.end ?? today;
  const start = query.start ?? utcDay(Date.parse(end) - 6 * dayMs);
  if (end > today || start > end || start < '2000-01-01' || Date.parse(end) - Date.parse(start) >= 180 * dayMs) return null;
  return { start, end };
}

export async function getSettings(db: D1Database): Promise<Settings> {
  const settings = await db.prepare(`SELECT hourly_days hourlyDays, daily_days dailyDays,
    collection_enabled collectionEnabled, last_cleanup lastCleanup FROM settings WHERE id = 1`)
    .first<Omit<Settings, 'collectionEnabled'> & { collectionEnabled: number }>();
  if (!settings) throw new Error('Settings missing');
  return { ...settings, collectionEnabled: settings.collectionEnabled === 1 };
}

export async function purgeExpired(db: D1Database, now = new Date(), update?: Omit<Settings, 'lastCleanup'>) {
  const queries = [];
  if (update) {
    queries.push(db.prepare('UPDATE settings SET hourly_days = ?, daily_days = ?, collection_enabled = ? WHERE id = 1')
      .bind(update.hourlyDays, update.dailyDays, Number(update.collectionEnabled)));
  }
  const stamp = now.toISOString();
  const hour = `${stamp.slice(0, 13)}:00:00Z`;
  const hourlyCutoff = "(SELECT strftime('%Y-%m-%dT%H:00:00Z', ?, '-' || (hourly_days * 24 - 1) || ' hours') FROM settings WHERE id = 1)";
  const dailyCutoff = "(SELECT date(?, '-' || (daily_days - 1) || ' days') FROM settings WHERE id = 1)";
  queries.push(
    db.prepare(`DELETE FROM analytics_hourly WHERE bucket < ${hourlyCutoff}`).bind(hour),
    db.prepare(`DELETE FROM analytics_daily WHERE day < ${dailyCutoff}`).bind(stamp),
    db.prepare(`DELETE FROM traffic_daily WHERE day < ${dailyCutoff}`).bind(stamp),
    db.prepare('UPDATE settings SET last_cleanup = ? WHERE id = 1').bind(stamp),
  );
  await db.batch(queries);
}

export async function eraseAnalytics(db: D1Database) {
  await db.batch([
    db.prepare('DELETE FROM analytics_hourly'),
    db.prepare('DELETE FROM analytics_daily'),
    db.prepare('DELETE FROM traffic_daily'),
  ]);
}

function bounds(range: DateRange) {
  return [`${range.start}T00:00:00Z`, `${range.end}T23:00:00Z`] as const;
}

type TotalRow = { event: EventName; total: number };
function totals(rows: TotalRow[]) {
  const result = emptyTotals();
  for (const row of rows) result[row.event] = row.total;
  return result;
}

function projectTitle(page: string) {
  return projectsByPage.get(page) ?? page.slice('projects/'.length);
}

function projectRows(db: D1Database, range: DateRange, sort: EventName, limit: number, offset = 0) {
  return db.prepare(`SELECT page,
    SUM(CASE WHEN event = 'page_view' THEN count ELSE 0 END) page_view,
    SUM(CASE WHEN event = 'github_click' THEN count ELSE 0 END) github_click,
    SUM(CASE WHEN event = 'cv_click' THEN count ELSE 0 END) cv_click
    FROM analytics_daily WHERE day BETWEEN ? AND ? AND page LIKE 'projects/%'
    GROUP BY page
    ORDER BY SUM(CASE WHEN event = ? THEN count ELSE 0 END) DESC, page ASC LIMIT ? OFFSET ?`)
    .bind(range.start, range.end, sort, limit, offset);
}

function named(rows: Omit<ProjectRow, 'title'>[]) {
  return rows.map((row) => ({ ...row, title: projectTitle(row.page) }));
}

export async function getOverview(db: D1Database, range: DateRange, granularity: 'day' | 'hour', now = new Date()): Promise<Overview> {
  const byHour = granularity === 'hour';
  const [total, series, top, settings] = await db.batch([
    db.prepare('SELECT event, SUM(count) total FROM analytics_daily WHERE day BETWEEN ? AND ? GROUP BY event').bind(range.start, range.end),
    byHour
      ? db.prepare("SELECT bucket, SUM(count) count FROM analytics_hourly WHERE bucket BETWEEN ? AND ? AND event = 'page_view' GROUP BY bucket").bind(...bounds(range))
      : db.prepare("SELECT day bucket, SUM(count) count FROM analytics_daily WHERE day BETWEEN ? AND ? AND event = 'page_view' GROUP BY day").bind(range.start, range.end),
    projectRows(db, range, 'page_view', 5),
    db.prepare('SELECT hourly_days, daily_days FROM settings WHERE id = 1'),
  ]);
  const data = new Map((series.results as { bucket: string; count: number }[]).map(({ bucket, count }) => [bucket, count]));
  const step = byHour ? hourMs : dayMs;
  const end = byHour ? Math.min(Date.parse(bounds(range)[1]), now.getTime()) : Date.parse(range.end);
  const retention = settings.results[0] as { hourly_days: number; daily_days: number };
  const current = Math.floor(now.getTime() / step) * step;
  const cutoff = current - ((byHour ? retention.hourly_days * 24 : retention.daily_days) - 1) * step;
  const timeline = [];
  for (let time = Date.parse(range.start); time <= end; time += step) {
    const bucket = byHour ? `${new Date(time).toISOString().slice(0, 13)}:00:00Z` : utcDay(time);
    timeline.push({ bucket, count: time < cutoff ? null : data.get(bucket) ?? 0 });
  }
  return {
    range, granularity, totals: totals(total.results as TotalRow[]), series: timeline,
    topProjects: named(top.results as Omit<ProjectRow, 'title'>[]).filter((row) => row.page_view > 0),
  };
}

export async function getTraffic(db: D1Database, range: DateRange, dimension?: Dimension): Promise<Traffic> {
  const rows = await db.prepare(`SELECT dimension, category, SUM(count) count FROM traffic_daily
    WHERE day BETWEEN ? AND ? AND (? IS NULL OR dimension = ?)
    GROUP BY dimension, category ORDER BY count DESC, category ASC`)
    .bind(range.start, range.end, dimension ?? null, dimension ?? null).all<TrafficCategory & { dimension: Dimension }>();
  const results: Traffic['dimensions'] = {};
  for (const group of dimension ? [dimension] : dimensions) {
    const categories = rows.results.filter((row) => row.dimension === group);
    const shown = categories.filter((row) => row.count >= 3).map(({ category, count }) => ({ category, count }));
    const small = categories.filter((row) => row.count < 3).reduce((sum, row) => sum + row.count, 0);
    if (small >= 3) shown.push({ category: 'Small groups', count: small });
    results[group] = shown;
  }
  return { range, dimensions: results };
}

export async function getProjects(db: D1Database, range: DateRange, sort: EventName, page: number, limit: number): Promise<ProjectReport> {
  const [rows, total] = await db.batch([
    projectRows(db, range, sort, limit + 1, (page - 1) * limit),
    db.prepare('SELECT event, SUM(count) total FROM analytics_daily WHERE day BETWEEN ? AND ? GROUP BY event').bind(range.start, range.end),
  ]);
  return { range, totals: totals(total.results as TotalRow[]), rows: named(rows.results.slice(0, limit) as Omit<ProjectRow, 'title'>[]), hasNext: rows.results.length > limit };
}

export async function getActivity(db: D1Database, range: DateRange, page: number, limit: number): Promise<Activity> {
  const rows = await db.prepare(`SELECT bucket, event, SUM(count) count FROM analytics_hourly WHERE bucket BETWEEN ? AND ?
    GROUP BY bucket, event HAVING SUM(count) >= 3 ORDER BY bucket DESC, event ASC LIMIT ? OFFSET ?`)
    .bind(...bounds(range), limit + 1, (page - 1) * limit).all<ActivityRow>();
  return { range, rows: rows.results.slice(0, limit), hasNext: rows.results.length > limit };
}
