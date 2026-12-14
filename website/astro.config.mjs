import { defineConfig } from 'astro/config';
import { fileURLToPath } from 'node:url';

const pages = process.env.PAGES_URL ? new URL(process.env.PAGES_URL) : undefined;

export default defineConfig({
  site: pages?.origin ?? 'https://willelx1.github.io',
  base: pages?.pathname.replace(/\/$/, '') || '/',
  trailingSlash: 'always',
  build: { format: 'directory' },
  vite: {
    build: { assetsInlineLimit: 0 },
    define: {
      __PORTFOLIO_MEDIA_DIR__: JSON.stringify(fileURLToPath(new URL('./.portfolio-cache/media/', import.meta.url))),
    },
  },
  security: {
    csp: {
      directives: [
        "default-src 'self'", "base-uri 'none'", "object-src 'none'", "form-action 'self'",
        "font-src 'self'", "img-src 'self' data:",
      ],
      styleDirective: { resources: ["'self'", { resource: "'unsafe-inline'", kind: 'attribute' }] },
    },
  },
});
