import { readFile, writeFile } from 'node:fs/promises';
import { z } from 'zod';

const kind = z.enum(['collector', 'admin']).parse(process.argv[2]);
const httpsOrigin = z.url().refine((value) => {
  const parsed = new URL(value);
  return parsed.protocol === 'https:' && parsed.origin === value;
}, 'Use an HTTPS origin without a path or trailing slash');

const production = z.object({
  D1_DATABASE_ID: z.uuid(),
  D1_DATABASE_NAME: z.string().regex(/^[a-zA-Z0-9_-]+$/).default('willelx1-analytics'),
}).parse(process.env);
const source = new URL(`../workers/${kind}/wrangler.json`, import.meta.url);
const config = JSON.parse(await readFile(source, 'utf8'));
if (config.d1_databases[0].database_id === production.D1_DATABASE_ID) throw new Error('Production requires a real D1 database ID');
config.d1_databases[0].database_id = production.D1_DATABASE_ID;
config.d1_databases[0].database_name = production.D1_DATABASE_NAME;
if (kind === 'collector') {
  config.vars = z.object({
    PORTFOLIO_ORIGIN: httpsOrigin,
    COLLECTOR_ENABLED: z.enum(['false', 'true']).default('false'),
  }).parse(process.env);
} else {
  config.vars = z.object({
    ACCESS_ISSUER: z.string().regex(/^https:\/\/[a-z0-9-]+\.cloudflareaccess\.com$/),
    ACCESS_AUDIENCE: z.string().regex(/^[a-f0-9]{64}$/),
    ADMIN_EMAIL: z.email(),
    ADMIN_ORIGIN: httpsOrigin,
  }).parse(process.env);
}
await writeFile(new URL('./wrangler.production.json', source), `${JSON.stringify(config, null, 2)}\n`);
