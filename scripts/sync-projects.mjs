import { createHash } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { marked } from 'marked';
import sanitizeHtml from 'sanitize-html';
import { z } from 'zod';
import { allowlistSchema, portfolioSchema } from './project-schema.mjs';

const api = 'https://api.github.com';
const projectFile = new URL('../website/src/data/projects.json', import.meta.url);
const mediaDirectory = new URL('../website/.portfolio-cache/media/', import.meta.url);
const headers = {
  Accept: 'application/vnd.github+json',
  'X-GitHub-Api-Version': '2022-11-28',
  ...(process.env.GITHUB_TOKEN && { Authorization: `Bearer ${process.env.GITHUB_TOKEN}` }),
};

function retryDelay(response, attempt) {
  const retryAfter = response.headers.get('retry-after');
  if (retryAfter) {
    const seconds = Number(retryAfter);
    return Number.isFinite(seconds) ? Math.max(1000, seconds * 1000) : Math.max(1000, Date.parse(retryAfter) - Date.now());
  }
  if (response.headers.get('x-ratelimit-remaining') === '0') {
    return Math.max(1000, Number(response.headers.get('x-ratelimit-reset')) * 1000 - Date.now());
  }
  return response.status === 403 || response.status === 429 ? 60_000 : 1000 * 2 ** attempt;
}

async function request(path, { optional = false, accept } = {}) {
  for (let attempt = 0; attempt < 3; attempt++) {
    let response;
    try {
      response = await fetch(api + path, {
        headers: { ...headers, ...(accept && { Accept: accept }) },
        redirect: 'error',
        signal: AbortSignal.timeout(20_000),
      });
    } catch (error) {
      if (attempt === 2) throw error;
      await delay(1000 * 2 ** attempt);
      continue;
    }
    if (optional && response.status === 404) return null;
    if (response.ok) return response;
    const limited = response.status === 429 || (response.status === 403 && (
      response.headers.has('retry-after') || response.headers.get('x-ratelimit-remaining') === '0'
      || (await response.text()).toLowerCase().includes('secondary rate limit')
    ));
    const wait = retryDelay(response, attempt);
    if ((!limited && response.status < 500) || attempt === 2 || !Number.isFinite(wait) || wait > 60_000) {
      throw new Error(`GitHub returned ${response.status} for ${path}`);
    }
    await delay(wait);
  }
}

async function json(path, optional = false) {
  return (await request(path, { optional }))?.json();
}

function repoPath(value) {
  return value.split('/').map(encodeURIComponent).join('/');
}

async function file(endpoint, path, branch, limit, optional = false) {
  const response = await request(`${endpoint}/contents/${repoPath(path)}?ref=${encodeURIComponent(branch)}`, { optional });
  if (!response) return null;
  const entry = z.object({ type: z.literal('file'), size: z.number(), content: z.string(), encoding: z.literal('base64') })
    .parse(await response.json());
  if (entry.size > limit) throw new Error(`File exceeds size limit: ${path}`);
  const buffer = Buffer.from(entry.content, 'base64');
  if (buffer.length !== entry.size) throw new Error(`File size mismatch: ${path}`);
  return buffer;
}

export function renderDocumentation(markdown, repoUrl, branch, path) {
  const docsUrl = `${repoUrl}/blob/${encodeURIComponent(branch)}/${repoPath(path)}`;
  const renderer = new marked.Renderer();
  renderer.html = () => '';
  renderer.image = ({ text }) => text ? marked.parseInline(text, { renderer }) : '';
  return sanitizeHtml(marked.parse(markdown, { renderer, gfm: true }), {
    allowedTags: ['p', 'a', 'h2', 'h3', 'h4', 'h5', 'h6', 'pre', 'code', 'ol', 'ul', 'li', 'blockquote', 'em', 'strong', 'del', 'hr', 'br', 'table', 'thead', 'tbody', 'tr', 'th', 'td'],
    allowedAttributes: { a: ['href'] },
    allowedSchemes: ['https', 'http', 'mailto'],
    allowProtocolRelative: false,
    transformTags: {
      h1: 'h2',
      a(tagName, attrs) {
        try {
          const href = new URL(attrs.href || '', docsUrl);
          return { tagName, attribs: { href: href.href } };
        } catch {
          return { tagName, attribs: {} };
        }
      },
    },
  });
}

function imageExtension(buffer) {
  if (buffer.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))) return 'png';
  if (buffer.subarray(0, 3).equals(Buffer.from('ffd8ff', 'hex'))) return 'jpg';
  if (buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP') return 'webp';
  throw new Error('Approved project media must be PNG, JPEG, or WebP');
}

const repoSchema = z.object({
  id: z.number(),
  full_name: z.string(),
  name: z.string(),
  private: z.boolean(),
  visibility: z.string(),
  description: z.string().nullable(),
  archived: z.boolean(),
  default_branch: z.string(),
  pushed_at: z.iso.datetime(),
  topics: z.array(z.string()).default([]),
  language: z.string().nullable(),
  stargazers_count: z.int().nonnegative(),
  forks_count: z.int().nonnegative(),
});

async function loadProject(entry) {
  const endpoint = `/repositories/${entry.id}`;
  const repo = repoSchema.parse(await json(endpoint));
  if (repo.id !== entry.id || repo.full_name.toLowerCase() !== entry.repository.toLowerCase() || repo.private || repo.visibility !== 'public') {
    throw new Error(`Approved repository is unavailable, renamed, or no longer public: ${entry.repository}`);
  }
  // Use one immutable commit across all approved files, even if a push lands mid-sync.
  const branch = repo.default_branch;
  const commit = z.object({ sha: z.string().regex(/^[a-f0-9]{40}$/) })
    .parse(await json(`${endpoint}/commits/${encodeURIComponent(branch)}`)).sha;
  const portfolioFile = await file(endpoint, 'portfolio.json', commit, 16_384, true);
  const remote = portfolioFile ? portfolioSchema.parse(JSON.parse(portfolioFile.toString('utf8'))) : null;
  if (remote?.visible === false) return null;
  if (remote?.slug && remote.slug !== entry.slug) throw new Error(`Slug must match the central allowlist: ${entry.repository}`);

  const repositoryUrl = `https://github.com/${repo.full_name}`;
  const languages = z.record(z.string(), z.int().nonnegative()).parse(await json(`${endpoint}/languages`));
  const release = await json(`${endpoint}/releases/latest`, true);
  const documentation = entry.documentation ?? remote?.documentation;
  const documentationHtml = documentation
    ? renderDocumentation((await file(endpoint, documentation, commit, 128_000)).toString('utf8'), repositoryUrl, commit, documentation)
    : '';
  const banner = entry.banner ?? remote?.banner;
  const files = [...new Set([banner, ...(entry.screenshots ?? remote?.screenshots ?? [])].filter(Boolean))];
  const assets = [];
  for (const path of files) {
    const buf = await file(endpoint, path, commit, 720_000);
    const name = `${entry.slug}-${createHash('sha256').update(buf).digest('hex').slice(0, 24)}.${imageExtension(buf)}`;
    assets.push({ path, name, buf });
  }
  const latest = release && z.object({
    tag_name: z.string().max(200),
    published_at: z.iso.datetime(),
    draft: z.literal(false),
    prerelease: z.literal(false),
  }).parse(release);

  return {
    assets,
    project: {
      slug: entry.slug,
      repository: repo.full_name,
      url: repositoryUrl,
      title: entry.title ?? remote?.title ?? repo.name,
      description: entry.description ?? remote?.description ?? repo.description ?? '',
      featured: entry.featured ?? remote?.featured ?? false,
      category: entry.category ?? remote?.category ?? 'Software',
      status: repo.archived ? 'archived' : (entry.status ?? remote?.status ?? null),
      language: repo.language,
      languages,
      topics: repo.topics,
      stack: entry.stack,
      updated: repo.pushed_at,
      stars: repo.stargazers_count,
      forks: repo.forks_count,
      release: latest ? {
        title: latest.tag_name,
        date: latest.published_at,
        url: `${repositoryUrl}/releases/tag/${encodeURIComponent(latest.tag_name)}`,
      } : null,
      editorial: entry.editorial ?? null,
      documentationHtml,
      banner: assets.find((asset) => asset.path === banner)?.name ?? null,
      screenshots: assets.filter((asset) => asset.path !== banner).map((asset) => asset.name),
    },
  };
}

export async function sync() {
  const entries = allowlistSchema.parse(JSON.parse(await readFile(new URL('../config/projects.json', import.meta.url), 'utf8')));
  const results = [];
  for (let offset = 0; offset < entries.length; offset += 3) {
    results.push(...await Promise.all(entries.slice(offset, offset + 3).map(loadProject)));
  }
  const visible = results.filter(Boolean);
  await mkdir(new URL('.', projectFile), { recursive: true });
  if (visible.some(({ assets }) => assets.length)) await mkdir(mediaDirectory, { recursive: true });
  for (const { assets } of visible) {
    for (const asset of assets) {
      const stagedAsset = new URL(`${asset.name}-${process.pid}.tmp`, mediaDirectory);
      await writeFile(stagedAsset, asset.buf);
      await rename(stagedAsset, new URL(asset.name, mediaDirectory));
    }
  }
  const temporary = new URL(`./projects-${process.pid}.tmp`, projectFile);
  await writeFile(temporary, `${JSON.stringify(visible.map(({ project }) => project), null, 2)}\n`);
  await rename(temporary, projectFile);
  console.log(`Synchronized ${visible.length} approved public projects`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  sync().catch((error) => {
    console.error(error instanceof Error ? error.message : 'Project synchronization failed');
    process.exitCode = 1;
  });
}
