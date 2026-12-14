# Portfolio development and deployment

## Run locally

Use Node.js 24 and install dependencies with `npm ci`. Run `npm run dev -- --host 127.0.0.1` for the public site at [127.0.0.1:4321](http://127.0.0.1:4321/). The checked-in catalogue supports offline development. `npm run sync:projects` refreshes it from GitHub.

To try analytics locally, apply the schema with `npm run db:local` and build the dashboard with `npm run build:admin`. Run `npm run dev:collector` and `npm run dev:admin` in separate terminals. Open [127.0.0.1:8788](http://127.0.0.1:8788/) for the dashboard. Restart the public development server with `PUBLIC_COLLECTOR_URL` set to `http://127.0.0.1:8787/v1/events`, then opt in on the public site. PowerShell syntax is shown below.

```powershell
$env:PUBLIC_COLLECTOR_URL = 'http://127.0.0.1:8787/v1/events'
npm run dev -- --host 127.0.0.1
```

Wrangler serves the local-only dashboard entry on loopback. The production dashboard uses a different entry that requires a valid Cloudflare Access assertion for every request. Keep local and production bindings separate.

```sh
npm run check
npm run lint
npm audit --audit-level=high
npm test
npx playwright install chromium
npm run test:e2e
```

The browser tests build a Pages artifact at the repository base path and use a separate local D1 database. They exercise project navigation, filtering, consent, data ingestion, reporting, and deletion. The Access tests verify signed, expired, wrong-audience, wrong-user, and forged assertions with local keys.

## Projects

The daily Pages build discovers repositories owned by `WilleLX1` through the public GitHub repository list. The library includes the reviewed batch in [config/repository-library.json](../config/repository-library.json), eligible public repos tagged `portfolio`, and featured write-ups. Run `node scripts/sync-projects.mjs --review` to see which repositories are listed or available for review. Add a numeric repository ID to the reviewed batch for one-time approval. A repo tagged `portfolio-hidden` is omitted from both the library and write-ups on the next successful build. Private, transferred, and disabled repos also drop out, and forks require a reviewed entry.

The library uses GitHub names, primary languages, descriptions, stars, topics, and last-push dates. Review entries can override the title and description and set a category. The Projects page supports search, language, category and status filters, and sorting by date, name, or stars.

Add a public repository's numeric GitHub ID, `owner/name`, and a stable slug to [config/projects.json](../config/projects.json) for a dedicated write-up. Blackwire, Clearway, and mic2discord have write-ups and are pinned on the home page. The sync checks repository identity and public visibility before reading content. An optional `portfolio.json` in the source repository may set `visible: false`, supply presentation metadata, and select same-repository documentation and raster images. Editorial values in the central file take precedence.

Use `documentation` for a repository-relative Markdown path, `banner` for one PNG, JPEG, or WebP up to 720 KB, and `screenshots` for up to four files of the same kind. Images referenced inline by README markup are omitted from the public site. The initial projects have diagrams on their cards and can display screenshots once approved media paths are available.

Write-ups include language breakdowns, the latest stable release, and forks. Documentation and approved media are fetched at one commit. A GitHub API or validation failure aborts deployment. Run `npm run sync:projects` locally to refresh the checked-in catalogue, or run **Deploy portfolio** in GitHub Actions for an immediate publication.

## GitHub Pages

In `WilleLX1/WilleLX1`, set **Settings → Pages → Source** to **GitHub Actions**. The project site is expected at `https://willelx1.github.io/WilleLX1/`. The workflow uses the base URL reported by GitHub and publishes only `website/dist` on relevant changes to `main`, daily, and on demand. The separate `WilleLX1.github.io` repository has its own site.

Keep the repository variable `PUBLIC_COLLECTOR_URL` unset for a public build with analytics disabled. Protect `main` with the CI status check if you require reviewed merges. The default `GITHUB_TOKEN` is used only during the catalogue sync.

## Cloudflare

1. Enable the account's `workers.dev` subdomain and create the D1 database `willelx1-analytics` on the Free plan. Record its ID. Wrangler will apply the migrations in order.
2. Set up Cloudflare Zero Trust. Create a self-hosted Access application for the complete admin Worker hostname `willelx1-admin.<account-subdomain>.workers.dev`. Give the application an allow policy for your exact account email, choose an identity provider that enforces MFA, and verify that the policy reaches all paths. Record the team issuer URL and the application's AUD. Preview URLs are disabled in Wrangler. If preview access is ever enabled, protect it with Access as well and update the application to use the intended origin.
3. Configure the `analytics-production` GitHub Environment and restrict deployments to `main`. Set the following values. Set `ENABLE_WORKER_DEPLOYS=true` as a repository Actions variable after provisioning the Cloudflare resources. Run **Deploy analytics Workers** manually for the first release.

| Variable | Value |
| --- | --- |
| `CLOUDFLARE_ACCOUNT_ID` | Cloudflare account ID |
| `D1_DATABASE_ID` | Production D1 UUID |
| `D1_DATABASE_NAME` | Optional name override, defaults to `willelx1-analytics` |
| `PORTFOLIO_ORIGIN` | `https://willelx1.github.io`, with no path or trailing slash |
| `COLLECTOR_ENABLED` | Leave unset or `false` until ready to collect |
| `ACCESS_ISSUER` | `https://<team>.cloudflareaccess.com` |
| `ACCESS_AUDIENCE` | Admin Access application AUD |
| `ADMIN_ORIGIN` | Admin Worker origin, with no trailing slash |

| Environment secret | Value |
| --- | --- |
| `ADMIN_EMAIL` | Exact identity authorized to view the dashboard |
| `CLOUDFLARE_D1_TOKEN` | Account-scoped token with D1 Edit for migrations |
| `CLOUDFLARE_ADMIN_TOKEN` | Account-scoped deploy token for the admin, with Workers Scripts Edit and the D1 binding access needed by Wrangler |
| `CLOUDFLARE_COLLECTOR_TOKEN` | Separate account-scoped deploy token for the collector, with Workers Scripts Edit and the D1 binding access needed by Wrangler |

Check that an incognito visit to the admin root and API prompts for Access authentication or is denied, and that your account signs in with MFA and can read Settings. Check that the admin preview URLs are disabled. The application validates JWT signature, issuer, audience, required claims, expiration, and administrator email before serving API or static files.

Before enabling public collection, review the privacy notice and provider processing terms for your deployment. Set `COLLECTOR_ENABLED=true`, redeploy the Workers, and set the repository variable `PUBLIC_COLLECTOR_URL` to `https://willelx1-collector.<account-subdomain>.workers.dev/v1/events`. Then run **Deploy portfolio**. Verify that a new browser instance sends requests only after opt-in. The dashboard can pause collection immediately.

## Analytics and maintenance

- Every accepted event increments an hourly and a daily counter. Page views also increment five separate breakdowns. No request or visitor rows are stored. Counters for a single event use one atomic D1 batch.
- Date ranges and buckets use UTC. A page view can occur multiple times for the same visitor. Recent activity groups at least three events by hour and event type, without project or traffic dimensions.
- Small traffic categories with fewer than three counts are combined when the combined total reaches three. Smaller totals are hidden from breakdowns.
- The collector uses the Cloudflare connection IP only as a rate-limiting key. Cloudflare applies limits per location. CORS and rate limits reduce abuse, and a client can still send fabricated events. A page view costs up to seven D1 row writes. The default application limits are 35 requests per client and 120 requests globally per location per minute. Monitor daily Workers and D1 usage in Cloudflare.
- The admin Worker runs retention daily at 02:17 UTC. The Settings panel permits shorter windows, reports the last successful cleanup, and offers confirmed deletion of aggregate data. The separate settings row remains available after deletion. Provider backups have their own retention.
- Look for failed CI and deployment runs in GitHub Actions, and check aggregate error rates and quota counters in Cloudflare. Worker request logging is disabled. A failed portfolio build leaves the last successful deployment available. Roll back a Worker through Cloudflare version history only to a release compatible with the applied migrations.

[GitHub Pages source configuration](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site) · [Cloudflare Access for Workers](https://developers.cloudflare.com/workers/configuration/cloudflare-access/) · [D1 pricing and quotas](https://developers.cloudflare.com/d1/platform/pricing/) · [PTS guidance on cookies and consent](https://www.pts.se/internet-och-telefoni/kakor-cookies)
