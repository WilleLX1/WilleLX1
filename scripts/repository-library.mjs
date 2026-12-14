import { z } from 'zod';

const ownerName = z.string().regex(/^[a-z0-9][a-z0-9-]{0,38}$/i);
const repositoryName = z.string().regex(/^[\w.-]{1,100}$/);
const repositoryId = z.int().positive();

export const libraryConfigSchema = z.strictObject({
  owner: ownerName,
  selected: z.array(z.strictObject({
    id: repositoryId,
    title: z.string().trim().min(1).max(80).optional(),
    description: z.string().trim().min(1).max(400).optional(),
    category: z.string().trim().min(1).max(50).optional(),
  })).refine((entries) => new Set(entries.map(({ id }) => id)).size === entries.length, 'Duplicate repository ID'),
});

export const githubRepositorySchema = z.object({
  id: repositoryId,
  name: repositoryName,
  owner: z.object({ login: ownerName }),
  private: z.boolean(),
  visibility: z.string(),
  description: z.string().nullable(),
  default_branch: z.string().min(1),
  pushed_at: z.iso.datetime().nullable(),
  language: z.string().nullable(),
  topics: z.array(z.string()).default([]),
  archived: z.boolean(),
  fork: z.boolean(),
  disabled: z.boolean(),
  stargazers_count: z.int().nonnegative(),
  forks_count: z.int().nonnegative(),
});

export function eligibleRepository(repo, owner) {
  return !repo.private && repo.visibility === 'public' && !repo.disabled
    && repo.owner.login.toLowerCase() === owner.toLowerCase()
    && !repo.topics.includes('portfolio-hidden');
}

export function repositoryUrl(repo) {
  return `https://github.com/${repo.owner.login}/${repo.name}`;
}

export function buildRepositoryLibrary(inventory, config, editorialIds, detailedProjects) {
  const selected = new Map(config.selected.map((entry) => [entry.id, entry]));
  return inventory.flatMap((repo) => {
    if (!eligibleRepository(repo, config.owner)) return [];
    const project = detailedProjects.get(repo.id);
    if (editorialIds.has(repo.id) && !project) return [];
    const entry = selected.get(repo.id);
    if (!project && !entry && (repo.fork || !repo.topics.includes('portfolio'))) return [];

    return [{
      id: repo.id,
      name: repo.name,
      url: repositoryUrl(repo),
      title: project?.title ?? entry?.title ?? repo.name,
      description: project?.description ?? entry?.description ?? repo.description?.trim().slice(0, 400) ?? '',
      language: repo.language,
      topics: repo.topics.filter((topic) => topic !== 'portfolio'),
      category: project?.category ?? entry?.category ?? null,
      status: repo.archived ? 'archived' : (project?.status ?? null),
      updated: repo.pushed_at,
      stars: repo.stargazers_count,
      projectSlug: project?.slug ?? null,
    }];
  }).sort((a, b) => (b.updated ?? '').localeCompare(a.updated ?? '') || a.name.localeCompare(b.name) || a.id - b.id);
}
