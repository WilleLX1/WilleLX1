import { expect, it } from 'vitest';
import { allowlistSchema, portfolioSchema } from '../../scripts/project-schema.mjs';
import { renderDocumentation } from '../../scripts/sync-projects.mjs';

it('validates the allowlist and rejects duplicate routes and unsafe file paths', () => {
  const entry = { id: 900, repository: 'owner/repo', slug: 'public-app' };
  expect(allowlistSchema.safeParse([entry]).success).toBe(true);
  expect(allowlistSchema.safeParse([entry, { ...entry, repository: 'owner/app', id: 901 }]).success).toBe(false);
  expect(portfolioSchema.safeParse({ visible: true, banner: '../external.svg' }).success).toBe(false);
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
