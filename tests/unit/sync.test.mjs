import { expect, it } from 'vitest';
import { allowlistSchema, portfolioSchema } from '../../scripts/project-schema.mjs';
import { buildRepositoryLibrary, libraryConfigSchema } from '../../scripts/repository-library.mjs';
import { renderDocumentation } from '../../scripts/sync-projects.mjs';

it('validates the allowlist and rejects duplicate routes and unsafe file paths', () => {
  const entry = { id: 900, repository: 'owner/repo', slug: 'public-app' };
  expect(allowlistSchema.safeParse([entry]).success).toBe(true);
  expect(allowlistSchema.safeParse([entry, { ...entry, repository: 'owner/app', id: 901 }]).success).toBe(false);
  expect(portfolioSchema.safeParse({ visible: true, banner: '../external.svg' }).success).toBe(false);
});

it('lists selected and tagged public repositories while respecting visibility and authored pages', () => {
  const config = libraryConfigSchema.parse({
    owner: 'Example',
    selected: [{ id: 1, title: 'Reviewed application' }, { id: 5 }],
  });
  const repository = (id, rest = {}) => ({
    id,
    name: `repo-${id}`,
    owner: { login: 'example' },
    private: false,
    visibility: 'public',
    topics: [],
    description: 'Repository description',
    language: 'TypeScript',
    pushed_at: '2026-01-01T10:00:00Z',
    stargazers_count: 0,
    fork: false,
    disabled: false,
    archived: false,
    ...rest,
  });
  const inventory = [
    repository(1),
    repository(2, { topics: ['portfolio', 'web'], pushed_at: '2026-02-01T10:00:00Z' }),
    repository(3),
    repository(4, { private: true, topics: ['portfolio'] }),
    repository(5, { topics: ['portfolio-hidden'] }),
    repository(6, { topics: ['portfolio'], owner: { login: 'another-owner' } }),
    repository(7, { topics: ['portfolio'], fork: true }),
    repository(8, { topics: ['portfolio'] }),
    repository(9),
    repository(10, { topics: ['portfolio'], disabled: true }),
  ];
  const editorialIds = new Set([8, 9]);
  const writeUp = { slug: 'featured-app', title: 'Featured app', description: 'A project write-up.' };
  const library = buildRepositoryLibrary(inventory, config, editorialIds, new Map([[9, writeUp]]));
  expect(library.map(({ id }) => id)).toEqual([2, 1, 9]);
  expect(library[0]).toMatchObject({ topics: ['web'], url: 'https://github.com/example/repo-2', projectSlug: null });
  expect(library[1].title).toBe('Reviewed application');
  expect(library[2]).toMatchObject({ title: 'Featured app', projectSlug: 'featured-app' });
});

it('sanitizes README markup and rewrites approved repository documentation links', () => {
  const html = renderDocumentation([
    '# Project', '', '[Guide](docs/guide.md) [Bad](javascript:alert(1))',
    '<img src="https://example.test/pixel" onerror="alert(1)">',
    '<script>alert(1)</script>', '', '![Tracking pixel](https://example.test/pixel)',
  ].join('\n'), 'https://github.com/owner/repo', 'main', 'README.md');
  expect(html).toContain('<h2>Project</h2>');
  expect(html).toContain('https://github.com/owner/repo/blob/main/docs/guide.md');
  expect(html).not.toMatch(/<img|<script|javascript:|onerror=/i);
});
