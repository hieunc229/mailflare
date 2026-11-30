# Plugin system: implementation log

Progress log for [PLUGINS.md](PLUGINS.md). Update it at the end of every session and in every PR.

Last updated: 2026-11-30 (session 1: workspaces, spike, plugin list decision). Branch: `plugin-impl`. Nothing committed yet.

## Start here

1. Read PLUGINS.md, `CLAUDE.md`, `AGENTS.md`, then this file.
2. **Next:** get answers to the [open questions](#open-questions). Phase 1 waits for question 2.
3. Rules from the owner:
   - Ask before running builds or deploys.
   - Ask before any change that overrides a past decision (moving tracking or the providers out of core).
   - Schema changes go in all three dialects.
   - UI uses `@/design-system` (plugins: `@mailflare/plugin-sdk/ui`).

## Status

| Phase / step | Status |
| --- | --- |
| Phase 0: package manager decision | Done (npm) |
| Phase 0: plugin list source | Done (file committed by the app) |
| Phase 0: file name and manual additions | Open |
| Workspaces (`packages/*`) | Done |
| Spike: hook, route, slot from `packages/` | Done |
| Spike: vinext bundling and Tailwind | Done, works |
| Spike: Git build network call and build secret | Dropped: no longer needed |
| Phase 1: SDK and host | **Next** (blocked on open questions) |
| Phase 2: build-time resolver | Not started |
| Phase 3: tracking plugin | Not started (needs override approval) |
| Phase 4: connectors | Not started (each needs override approval) |
| Phase 5: sandbox | Not started |

## Decisions made during implementation

| Decision | Why |
| --- | --- |
| npm workspaces, `yarn.lock` deleted | Owner's call. The file was untracked and gitignored; the `.gitignore` entry stays. |
| `dev`, `build`, `start`, `preview` scripts call `vp <command> .` | With workspaces, a bare `vp build` at the root exits 1: "needs a target package". |
| Dockerfile copies `packages/` into the deps and runtime stages | `npm ci` needs every workspace manifest; `node_modules/@mailflare/*` are links into `packages/`. |
| Spike includes a minimal `@mailflare/plugin-sdk` | Needed to give the plugin design-system UI without the `@/` alias. |
| Spike splits server and UI entries (`.` and `./ui`) | See deviation 1. |
| The app commits the plugin list file to the installation repo; the build no longer calls the live app (owner approved, PLUGINS.md §10.2) | A build secret cannot be set automatically, and the current update workflow cannot trigger a rebuild. |
| The list file also records the features it was computed for | Otherwise a plugin extracted by a newer release would be dropped by an older list. |
| Spike page is a new public route `/plugin-spike` | Verifiable without signing in; leaves existing pages untouched. Temporary. |

## Spike findings

Checked locally on Node 26.13.1, npm 11.20.0.

### Works

| Check | Result |
| --- | --- |
| `npm run build` (vinext) | Passes. Plugin hook, route and UI are in `dist`. |
| `npm run build:node` (Next, Turbopack) | Passes. Same code in `.next-node`. No `transpilePackages` needed. |
| `npm run dev` | `GET /api/plugins/spike/ping` returns 200 `{"message":"route + server hook"}`. |
| UI slot in browser | Renders design-system components, button calls the route, no console errors. |
| Hot reload | Editing the plugin's component updates the page without losing state. |
| Tailwind v4 | Classes used only by the plugin are in the built CSS (both builds) and apply in the browser. **No `@source` needed.** |
| `npx tsc --noEmit` | No errors in plugin or host files. 6 errors elsewhere: 3 stale `.next-node/dev` types, `DomainDnsDetails.tsx` (1), `mcp/admin-tools.ts` (2). Those files are unchanged. |

### Broke, fixed

- Bare `vp build` fails at a workspace root (see decisions). Anyone with a custom script or command calling `vp build` / `vp dev` without `.` is affected.

### Not verified

- Docker image build, `npm run build:vercel`, `wrangler deploy` (or `--dry-run`) from a workspace root, `npm run lint`, `node --test`.
- The catch-all's 404 and private-route session check; only the public route was called.
- Tailwind relies on automatic source detection from the repo root. Packages installed into `node_modules` (external plugins, Phase 2) will **not** be scanned; the resolver must emit `@source` lines for them.
- Tailwind also scans Markdown in `implementations/`, so class names written there end up in the CSS.

### Cloudflare Git build and build secrets (documentation only)

Sources: Workers Builds [configuration](https://developers.cloudflare.com/workers/ci-cd/builds/configuration/), [build image](https://developers.cloudflare.com/workers/ci-cd/builds/build-image/), [API reference](https://developers.cloudflare.com/workers/ci-cd/builds/api-reference).

- Outbound network from a build command is **not documented** either way. Must be tested.
- Build variables and secrets are separate from the Worker's runtime variables. They are not readable at runtime, and runtime values (including `APP_URL`) are not documented as reaching the build.
- They are set in the dashboard (Worker → Settings → Build → Build variables and secrets) or through the Builds API.
- The Builds API needs a **user-owned** token with "Workers Builds Configuration: Edit". Account-owned tokens are rejected. `docs/deploy-cloudflare.md` tells admins to create an account token for `CF_TOKEN`, so the app cannot store the secret itself.
- Whether the Deploy to Cloudflare button can prompt for build variables: not documented in the pages read.
- Injected variables include `WORKERS_CI=1`, `WORKERS_CI_BRANCH`, `WORKERS_CI_COMMIT_SHA`.
- The lockfile picks the package manager; only `package-lock.json` is tracked.

The real-build check is not needed since the build no longer calls the app. `scripts/spike-build-check.mjs` is unused and can be deleted with the spike.

## Deviations from PLUGINS.md and proposed changes

Items 3 to 5 are resolved in PLUGINS.md (plugin list file). Items 1 and 2 are not applied yet.

1. **Split server and UI entries (§3, §4).** The sketch puts `ui` inside `definePlugin` next to server hooks. A client slot importing that object would pull server code into the browser bundle. Proposal: package exports `.` (server) and `./ui`; the resolver writes `src/plugins/generated.ts` and `src/plugins/generated-ui.tsx`.
2. **SDK design-system re-export (§3).** Works today through a relative path into `src/design-system`, which itself uses `@/`. So the SDK only builds inside this repo. Fine for `packages/`; publishing the SDK for external plugins would need the design system moved or packaged.
3. **Build-time usage call (§10.2) conflicts with "admins do nothing".** The build secret and `APP_URL` have to be entered by hand on Cloudflare (or with a user token the app does not have). Without them every existing install stays on `legacy`, so nothing breaks but nothing is trimmed. Vercel is different: one set of environment variables serves build and runtime.
4. **Automatic rebuild (§4, §10.2) does not work with the current workflow.** In `.github/workflows/deploy-update.yml` (reworked in `15697a79`):
   - with no new upstream commit it exits at "Repository is already up to date" (lines 77, 86), so nothing is pushed and nothing rebuilds;
   - with no target it installs the latest release (line 55), so a "rebuild" could also upgrade the app.
5. **Optional plugin config file (§4) would be deleted by updates.** The workflow replaces the whole tracked tree (`git read-tree --reset`, line 75; also stated in `docs/deployment.md`). It does not merge, whatever PLUGINS.md and CLAUDE.md say. A config file must be explicitly preserved by the workflow.

**Resolution of 3 to 5 (approved 2026-11-30, PLUGINS.md updated, no code yet):** the app writes the plugin list into a file in the installation repo with `GITHUB_UPDATE_TOKEN`; the commit triggers the build. The update workflow must keep that file: this overrides the replace-the-whole-tree behaviour of `15697a79`, so that PR starts with `**Override past decision**: ...`. Installs without a token stay on `legacy`.

To check when implementing: the new `deploy-update.yml` reaches an install only with the update that ships it, and that run still uses the old workflow (which deletes the file; the app must write it again). Committing must not conflict with a running update.

## Open questions

1. Name of the plugin list file, and may admins add plugins in it by hand (or in a second file)?
2. Accept the server/UI split (deviation 1)? Needed for Phase 1.
3. Remove the spike now, or keep it until Phase 1 replaces it? It exposes public `/plugin-spike` and `/api/plugins/spike/ping`, so it must not reach `main` (merging deploys).

## Key files

| File | What | Temporary? |
| --- | --- | --- |
| `package.json`, `package-lock.json` | `workspaces`, `vp … .` scripts | No |
| `Dockerfile` | copies `packages/` | No |
| `tests/e2e/README.md` | `vp dev .` | No |
| `implementations/PLUGINS.md` | package manager and plugin list file marked decided; §4, §10.2, §10.6, §11.2, §13 rewritten for the list file | No |
| `packages/plugin-sdk/` | `definePlugin`, types, `./ui` re-export | Grows into the real SDK |
| `src/plugins/generated.ts`, `generated-ui.tsx` | hand-written registry | Replaced by the resolver |
| `src/plugins/plugin-slot.tsx`, `hooks.ts` | minimal host | Rewritten in Phase 1 (no priorities, timeouts or error policy) |
| `src/app/api/plugins/[id]/[...path]/route.ts` | route host | Rewritten in Phase 1 (no rate limit, no API key scope) |
| `packages/plugin-spike/` | dummy plugin | **Delete** |
| `src/app/plugin-spike/page.tsx` | spike page | **Delete** |
| `scripts/spike-build-check.mjs` | Workers Builds check | **Delete** |

Removing the spike also means clearing its imports from the two generated files and running `npm install`.
