import { z } from 'zod';
import { sources } from './telemetry';
import allowlist from '../../config/projects.json';

export const events = ['page_view', 'github_click', 'cv_click'] as const;
export const dimensions = ['country', 'source', 'device', 'os', 'browser'] as const;
export type EventName = typeof events[number];
export type Dimension = typeof dimensions[number];
export const projectsByPage = new Map(allowlist.map(({ slug, title }) => [`projects/${slug}`, title ?? slug]));
const pages = new Set(['home', 'projects', 'cv', 'privacy', 'research', 'blog', 'contact', ...projectsByPage.keys()]);
const page = z.string().max(80).refine((value) => pages.has(value));

export const eventSchema = z.discriminatedUnion('event', [
  z.strictObject({ event: z.literal('page_view'), page, source: z.enum(sources) }),
  z.strictObject({ event: z.enum(['github_click', 'cv_click']), page }),
]);
export const settingsSchema = z.strictObject({
  hourlyDays: z.int().min(1).max(30),
  dailyDays: z.int().min(1).max(180),
  collectionEnabled: z.boolean(),
}).refine((settings) => settings.hourlyDays <= settings.dailyDays);

const dates = {
  start: z.iso.date().optional(),
  end: z.iso.date().optional(),
};
const pagination = {
  page: z.string().regex(/^[1-9]\d?$/).transform(Number).optional(),
  limit: z.string().regex(/^(?:[1-9]|[1-4]\d|50)$/).transform(Number).optional(),
};
export const overviewQuery = z.strictObject({ ...dates, granularity: z.enum(['day', 'hour']).optional() });
export const trafficQuery = z.strictObject({ ...dates, dimension: z.enum(dimensions).optional() });
export const projectsQuery = z.strictObject({ ...dates, ...pagination, sort: z.enum(events).optional() });
export const activityQuery = z.strictObject({ ...dates, ...pagination });
