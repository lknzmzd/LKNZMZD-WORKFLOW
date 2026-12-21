# Cloudflare Pages — workflow.lknzmzd.com

This repository contains two separate components:

1. **Public static preview** in `site/` — safe to publish on Cloudflare Pages.
2. **Local Node.js / SQLite operations engine** in `src/` — **not** deployed by Pages.

## Connect GitHub to Cloudflare Pages

1. Open Cloudflare Dashboard → **Workers & Pages** → **Create** → **Pages** → **Connect to Git**.
2. Select `lknzmzd/LKNZMZD-WORKFLOW`, branch `main`.
3. Configure:
   - **Framework preset:** None
   - **Build command:** leave empty
   - **Build output directory:** `site`
   - **Root directory:** repository root (default)
4. Deploy. Verify the generated `*.pages.dev` URL first.
5. Under the Pages project → **Custom domains**, add `workflow.lknzmzd.com`. Follow Cloudflare's DNS validation prompts.
6. Subsequent commits to `main` trigger Pages redeployments automatically.

## What the public demo does

The demo is a browser-only illustration. Its synthetic incidents are reset on refresh. It does not call an API, store credentials, control equipment, or contain employer data. The public website does **not** provide login or operational incident management.

## Before publishing a real operational app

- Build and verify an authenticated API with company/site isolation and least-privilege authorization.
- Choose a compatible hosted database and deploy the API separately. Node.js `node:sqlite` and local files do not become durable backend storage merely by connecting Pages to GitHub.
- Add origin controls, HTTPS, rate limits, secure sessions, backups, audit retention and cross-tenant authorization tests.
- Never expose SQLite files, environment secrets or private customer/warehouse records in the Pages output.
- Treat WORKFLOW as recordkeeping only, never a machinery control or safety interlock.

## Local preview

Open `site/index.html` in a browser. The static files use root-relative `/styles.css` and `/app.js` paths, so for local testing serve `site/` as the web root (for example with any static-file server). Cloudflare Pages serves that folder as the root automatically.

## Backend

The current verified engine is v0.2.0. Use Node.js 22.16+ (22.x) or Node.js 24+ and run `npm test`. See [README](../README.md) and [roadmap](ROADMAP.md).
