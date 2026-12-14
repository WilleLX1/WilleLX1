import type { Dimension, EventName } from './contracts';
export interface DateRange { start: string; end: string }
export interface Totals { page_view: number; github_click: number; cv_click: number }
export interface ProjectRow extends Totals { page: string; title: string }
export interface Overview {
  range: DateRange;
  granularity: 'day' | 'hour';
  totals: Totals;
  series: { bucket: string; count: number | null }[];
  topProjects: ProjectRow[];
}
export interface TrafficCategory { category: string; count: number }
export interface Traffic {
  range: DateRange;
  dimensions: Partial<Record<Dimension, TrafficCategory[]>>;
}
export interface ProjectReport {
  range: DateRange;
  totals: Totals;
  rows: ProjectRow[];
  hasNext: boolean;
}
export interface ActivityRow { bucket: string; event: EventName; count: number }
export interface Activity { range: DateRange; rows: ActivityRow[]; hasNext: boolean }
export interface Settings {
  hourlyDays: number;
  dailyDays: number;
  collectionEnabled: boolean;
  lastCleanup: string | null;
}
