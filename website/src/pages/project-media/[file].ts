import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { APIRoute } from 'astro';
import { projects } from '../../lib/site';

declare const __PORTFOLIO_MEDIA_DIR__: string;

export function getStaticPaths() {
  const files = new Set(projects.flatMap((project) => [project.banner, ...project.screenshots]));
  return [...files].filter((file): file is string => file !== null).map((file) => ({ params: { file } }));
}

export const GET: APIRoute = async ({ params }) => {
  const file = params.file ?? '';
  if (!/^[a-z0-9-]+-[a-f0-9]{24}\.(png|jpg|webp)$/.test(file)) return new Response(null, { status: 404 });
  const extension = file.slice(file.lastIndexOf('.') + 1);
  const mime = extension === 'jpg' ? 'image/jpeg' : `image/${extension}`;
  const data = await readFile(join(__PORTFOLIO_MEDIA_DIR__, file));
  return new Response(Uint8Array.from(data), { headers: { 'Content-Type': mime } });
};
