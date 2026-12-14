import catalogue from '../data/projects.json';

export interface Project {
  slug: string;
  repository: string;
  url: string;
  title: string;
  description: string;
  featured: boolean;
  category: string;
  status: string | null;
  language: string | null;
  languages: Record<string, number>;
  topics: string[];
  stack: string[];
  updated: string | null;
  stars: number;
  forks: number;
  release: { title: string; date: string; url: string } | null;
  editorial: { problem: string; architecture: string; outcome: string } | null;
  documentationHtml: string;
  banner: string | null;
  screenshots: string[];
}

export interface RepositoryListing {
  id: number;
  name: string;
  url: string;
  title: string;
  description: string;
  language: string | null;
  topics: string[];
  category: string | null;
  status: string | null;
  updated: string | null;
  stars: number;
  projectSlug: string | null;
}

export const repositories: RepositoryListing[] = catalogue.repositories;
export const projects: Project[] = catalogue.projects.map((project) => ({
  ...project,
  languages: Object.fromEntries(
    Object.entries(project.languages).flatMap(([name, bytes]) => typeof bytes === 'number' ? [[name, bytes] as const] : []),
  ),
}));
export const github = 'https://github.com/WilleLX1';
export const contact = 'https://github.com/WilleLX1/WilleLX1/issues/new';
export const statusLabels: Record<string, string> = {
  'in-development': 'In development', published: 'Published', maintained: 'Maintained', archived: 'Archived',
};

export function url(path = '') {
  const base = import.meta.env.BASE_URL.replace(/\/$/, '');
  return `${base}/${path.replace(/^\//, '')}`;
}

export function dateLabel(iso: string) {
  return new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(iso));
}

function collectorEndpoint(value: string | undefined) {
  if (!value) return '';
  const endpoint = new URL(value);
  const local = import.meta.env.DEV && endpoint.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(endpoint.hostname);
  if ((!local && endpoint.protocol !== 'https:') || endpoint.username || endpoint.password
    || endpoint.pathname !== '/v1/events' || endpoint.search || endpoint.hash) {
    throw new Error('PUBLIC_COLLECTOR_URL must be an HTTPS URL ending in /v1/events');
  }
  return endpoint.href;
}

export const analyticsEndpoint = collectorEndpoint(import.meta.env.PUBLIC_COLLECTOR_URL);
