# Move progress: plugins to their own repositories

Plan: [move.md](move.md). Read this file first, then continue from "Next". Update it after every step.

## Scope (owner, 2026-12-14)

- Move every package in `packages/` to its own repository in `coworkinc`.
- The Mailflare repository itself is **not** moved yet. Later moved: see "Repository move".

## Checked before the move (2026-12-14)

- Step 0 is released: `v0.6.0` on `hieunc229/mailflare`.
- `gh` account `hieunc229` is admin of `coworkinc`. The organization holds only `mailflare-multi-tenant`: no plugin repository yet.
- Mailflare is public, AGPL-3.0. No package has its own LICENSE file or `repository` field.
- 26 packages, all at 1.0.0.
- `app-launcher` was added after `v0.6.0` (not in any release).
- `plugin-sdk` cannot leave yet: it imports Mailflare's `src/` (`mail-types.d.ts`, `host/` facades).

## Decisions (owner, 2026-12-14)

- Official repositories are named like the old folders (`coworkinc/plugin-app-booking`). The config key stays the id (`app-booking`).
- Someone else's plugin, by convention: `{username}/coworkinc-{type}-{name}` (the owner typed `coworkin-`; read as `coworkinc-`).
- Later, not now: npm support, official packages under `@coworkinc/`.
- Public repositories. Copy, remove from `packages/`, test. Do not commit the Mailflare changes yet.

## Status: move done, committed and pushed

- 24 public repositories with release `v1.0.0`. `plugin-sdk` is part of Mailflare, in `src/plugins/sdk` (owner, 2026-12-14).
- Plugins download into `packages/plugin-<id>` (gitignored; owner, 2026-12-14) on every `npm run db:bundle`, then get linked into `node_modules`. `packages/` is not an npm workspace, so the lock file never lists a plugin.
- All official plugins are downloaded (`DEFAULT_PLUGINS` in `scripts/resolve-plugins-utils.mjs`); the config picks which are built.
- Their npm dependencies are now in Mailflare's `package.json`.
- The 14 repositories whose tests named paths had `v1.0.0` replaced on 2026-12-14 (owner approved; nothing used it yet).
- 115 tests moved into the plugin repositories. `npm test` runs all: 2899 pass, 0 fail, 2 skipped.
- Cloudflare build and Node build passed from a clean `npm ci` . `npm run build` passed again after the move to `packages/`; the Node build and the clean `npm ci` were not repeated.

## How to change a plugin now

Clone its repository into `packages/plugin-<id>` (a folder with `.git` is never overwritten), commit and release there,
then raise its version in `DEFAULT_PLUGINS` and `mailflare.config.json`.

## Left to do

- Not tested: Docker build, a real Cloudflare or Vercel deploy, opening the running app. (Vercel build alone passed; see "Leftover items".)

## Repository move

- Done: transferred to `coworkinc/mailflare`; local `origin` points there.
- Done and pushed: repository links, workflow guards and the Docker image address (move.md steps 4-6); website links `mailflare.co` to `cowork.inc`.
- Decided (owner, 2026-12-14): no images to `ghcr.io/hieunc229/mailflare` any more; only `ghcr.io/coworkinc/mailflare`. No token needed.
- `ghcr.io/coworkinc/mailflare` has no image until the image workflow runs (next release, or a manual run). Until then `docker-compose.image.yml` cannot pull. After the first run, check the package is public.
- Later: reconnect Cloudflare's deploy, check Actions secrets, publish the next release.

## Checked again (2026-12-14)

- Done: GitHub `Checks` workflow switched back on; repository website set to `https://cowork.inc`; README link fixed in 24 plugin repositories.
- `cowork.inc` mail: fixed 2026-12-14; delivery to `hello@cowork.inc` confirmed by the owner, and the live pricing page shows it.
- Open: `www.cowork.inc` answers 404; `ghcr.io/coworkinc/mailflare:latest` appears only with the next release.
- `packages/plugin-app-email` has a local commit not on GitHub and uncommitted changes; its README link there updates on the next pull.

## Open items before the repository transfer

- [x] 2 type errors in `src/lib/email/send.ts` fixed. `npx tsc --noEmit` passes.
- Skipped: GitHub token for release checks. Done instead: the plugin list, see "Leftover items". Admin search and a landing page can read the same file later.
- [x] `docs/` and CLAUDE.md match the new layout.

## Leftover items (2026-12-14)

- [x] Code-style errors: all 6 fixed. `npm run lint` and `npx tsc --noEmit` pass.
- Docker build: skipped, Docker Desktop was not running.
- [x] Vercel build (`npm run build:vercel`, local only): passed. Nothing uploaded.
- Not tried in the running app: the screens touched by the code-style fixes.
- [x] Plugin list repository: [coworkinc/plugins](https://github.com/coworkinc/plugins) created (public, owner approved). `plugins.json` has 27 plugins; a GitHub Action rebuilds it hourly.
- [x] Update checks read the list. `npm run lint` and `npx tsc --noEmit` pass. Tests not run.

### Plugin list: follow-ups

- Plugin page text comes from each plugin's README, which is still developer notes.
- Plugins other than apps have no icon (`icon` is `null`), and Launcher has none.
- Not seen yet: the hourly job saving a change on its own, and the new "Show older versions" button in the running app.

## Owner's tests (not run)

- Docker: `docker build .` (or `docker compose up -d --build`).
- Cloudflare: `npm run upload` (uploads a version without making it live), or `npm run deploy` (goes live).
- Vercel: `npx vercel deploy` (preview deploy). `npm run build:vercel` already passed.

## Repositories

| Old folder | Repository | Released |
| --- | --- | --- |
| plugin-app-booking | coworkinc/plugin-app-booking | v1.0.0 |
| plugin-app-calendar | coworkinc/plugin-app-calendar | v1.0.0 |
| plugin-app-calls | coworkinc/plugin-app-calls | v1.0.0 |
| plugin-app-contacts | coworkinc/plugin-app-contacts | v1.0.0 |
| plugin-app-drive | coworkinc/plugin-app-drive | v1.0.0 |
| plugin-app-email | coworkinc/plugin-app-email | v1.0.0 |
| plugin-app-launcher | coworkinc/plugin-app-launcher | v1.0.0 |
| plugin-calls-cloudflare | coworkinc/plugin-calls-cloudflare | v1.0.0 |
| plugin-calls-jitsi | coworkinc/plugin-calls-jitsi | v1.0.0 |
| plugin-db-d1 | coworkinc/plugin-db-d1 | v1.0.0 |
| plugin-db-libsql | coworkinc/plugin-db-libsql | v1.0.0 |
| plugin-db-mysql | coworkinc/plugin-db-mysql | v1.0.0 |
| plugin-db-neon | coworkinc/plugin-db-neon | v1.0.0 |
| plugin-db-pglite | coworkinc/plugin-db-pglite | v1.0.0 |
| plugin-db-planetscale | coworkinc/plugin-db-planetscale | v1.0.0 |
| plugin-db-postgres | coworkinc/plugin-db-postgres | v1.0.0 |
| plugin-db-postgres-js | coworkinc/plugin-db-postgres-js | v1.0.0 |
| plugin-email-cloudflare | coworkinc/plugin-email-cloudflare | v1.0.0 |
| plugin-email-imap | coworkinc/plugin-email-imap | v1.0.0 |
| plugin-email-resend | coworkinc/plugin-email-resend | v1.0.0 |
| plugin-email-ses | coworkinc/plugin-email-ses | v1.0.0 |
| plugin-email-smtp | coworkinc/plugin-email-smtp | v1.0.0 |
| plugin-storage-r2 | coworkinc/plugin-storage-r2 | v1.0.0 |
| plugin-tracking | coworkinc/plugin-tracking | v1.0.0 |
| plugin-sdk | none: `src/plugins/sdk` | |
