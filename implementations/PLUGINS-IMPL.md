# Plugin system: implementation log

Progress log for [PLUGINS.md](PLUGINS.md). Update it at the end of every session and in every PR.

Last updated: 2026-11-30 (session 1). Branch: `plugin-impl`. Committed locally; not pushed, not merged, not deployed.

## Start here

1. Read PLUGINS.md, `CLAUDE.md`, `AGENTS.md`, then this file.
2. Phases 0 to 4 are built. **Next:** the owner's review of the [open questions](#open-questions), then push and PR.
3. Merging to `main` deploys. Confirm with the owner first.
4. Schema changes go in all three dialects. UI uses `@/design-system` (plugins: `@mailflare/plugin-sdk/ui`).

## Status

| Phase / step | Status | Commit |
| --- | --- | --- |
| Phase 0: decisions (npm, list file) | Done | |
| Workspaces and spike (spike since removed) | Done | `2d884c3d` |
| Phase 1: SDK and host | Done | `2d884c3d` |
| Phase 2: resolver, presets, usage checks, list file, admin page, MCP, REST, assistant | Done | `8fa8651c` |
| Phase 3: tracking plugin | Done | `6daa413f` |
| Phase 4: database connectors (7) | Done | `7feb6792` |
| Phase 4: Resend connector | Done | `1428dd69` |
| Phase 4: Amazon SES connector | Done | `1b4be25a`, test `6f052cdf` |
| Phase 4: Cloudflare and SMTP | Kept in core (see [Mail connectors](#mail-connectors)) | |
| Phase 5: sandbox | Deferred by the owner | |

## Owner approvals

- Tracking, mail providers and database drivers may move to plugins; mail and database defaults stay Cloudflare.
- Local builds, type check, lint, tests and dev server may run without asking; commit each finished step on `plugin-impl`. No deploys, pushes or merges.
- `.github/workflows/deploy-update.yml` must **not** change (keeping the list file there was not approved).
- One list file, two keys. Existing installs keep a plugin only if the feature is used, applied automatically.
- Stop after Phase 4.

## Mail connectors

- `packages/plugin-resend` and `packages/plugin-ses` hold the provider logic and export `./mail` (`defineMailConnector`).
- Core keeps the same URLs, permission checks, DNS, suppression rules, intake, settings columns and the Domains page UI. It reaches a connector through `src/lib/mail-connectors/` (`registry.ts`, `host.ts`).
- A connector sees only a `MailHost`: its declared env names and `app_settings` columns, DNS, saved provider states, intake, suppressions, the bucket and system mail.
- Without the connector, its webhooks answer 404 (the provider retries), status reads are empty, and sending or setup says to install it on Admin → Plugins and redeploy.
- Catalog kind `provider`: no on/off switch, never removed while a domain, env var or saved credential uses it.
- **Cloudflare stays in core:** it is the default, and receiving lives in the `worker.ts` `email` export.
- **SMTP stays in core:** it is the self-hosted runtime's `EMAIL` binding and port 25 listener, not a per-domain provider.
- The signed AWS client (`src/lib/aws/{client,sigv4,xml}.ts`) stays in core because object storage uses it; the SDK re-exports it as `@mailflare/plugin-sdk/aws`.

## Decisions and deviations from PLUGINS.md

| Topic | What was built |
| --- | --- |
| Package manager | npm workspaces; `dev`, `build`, `start`, `preview` call `vp <command> .` (bare `vp build` fails at a workspace root) |
| Entries | Server (`.`) and browser (`./ui`) are separate; resolver writes `generated.ts`, `generated-ui.tsx`, `generated-db.ts`, `catalog.json` (all gitignored) |
| Explicit choices | `plugin_states`, not `app_settings.plugin_choices` |
| Who manages | Primary admin only, including API keys with the `plugins` scope |
| Assistant | `propose_plugin_change` returns `needs_confirmation` and `reviewUrl` `/plugins`; it never applies a change |
| Hooks | No per-hook `errorPolicy`; rate limits are in memory |
| UI slots | Added `message.list.indicator` |
| Plugin migrations | Statement arrays with their own ledger. Tracking tables stay in the core schema and migrations, so new installs still create them |
| Tracking | Default stays in `user_compose_preferences`; `trackOpens` kept and `pluginOptions` added; list field `openCount` is now `plugins.tracking.openCount`; opens and domain-host routes moved under `/api/plugins/tracking/` |
| SDK | `./ui` re-exports core design-system and a few client helpers by relative path, so it builds only inside this repo |
| Database connectors | Only the library loaders moved; executors and dialect logic stay in core. Connectors cannot be disabled, only removed from a build, never the active one |
| List sync | Runs on Workers and Vercel, not on the self-hosted server |
| Docker | `full` preset |
| Rollout order | Database connectors done before mail providers |
| Mail connector shape | One connector with `sending`, `receiving`, `routes` and `queries` instead of separate `SendingConnector` and `ReceivingConnector` |
| Mail secrets | **Not moved.** They stay in `app_settings`; no data migration, rollback stays safe |
| Mail settings UI | Stays in core (Domains page, AWS credentials panel) |
| Provider column values | Unchanged (typed `resend` and `ses`), so a third-party mail connector is not possible yet |
| Not built | `ctx.dns` for feature plugins (mail connectors use `MailHost.dns`), external plugin installation (and Tailwind `@source` lines for it) |
| i18n | New `plugins.*` keys are English only. Read-receipt strings (all locales) moved into the plugin |

## Self-update and the list file

The unchanged update workflow replaces the tracked tree, so an update removes `mailflare.plugins.json`, including the admin's `include` list. That build uses `legacy` (every former core feature), then the app writes the file again: one extra build per update. Installations without `GITHUB_UPDATE_TOKEN` stay on `legacy`.

## Verification

| Check | Result |
| --- | --- |
| `npm run build`, `npm run build:node`, `minimal` preset build | Pass with the mail connectors. `dist` sizes measured before them: full 27,428 KB, minimal 26,072 KB |
| `db:smoke` SQLite and PGlite | 67/67 each |
| `node --test tests/*.test.mjs` | No new failures against the baseline. Some existing tests fail or are flaky without these changes (including the i18n catalog test) |
| `npx tsc --noEmit` | 3 existing errors (`DomainDnsDetails.tsx`, `mcp/admin-tools.ts`) |
| Lint | Only existing errors |
| Missing mail connector | `tests/mail-connectors-missing.test.mjs` |
| Self-hosted server, no provider accounts | AWS credentials, SES and Resend status routes; the four provider webhooks refuse unsigned or unconfigured calls; Domains page turns on SES and shows the credentials form |
| Browser, self-hosted server | Plugins page; composer toggle; send with local SMTP sink (pixel present); pixel fetch; list eye icon; reader "Opened" panel; compose default setting; domain pixel-address card; plugin off (toggle and setting gone, send has no pixel, API 404, old pixel still returns GIF) and on again |

The reader "Opened" panel appears only on conversation cards, not on the currently opened message. `main` behaves the same.

**Not verified:** any call to a live Resend or AWS account (covered only by tests with faked responses), MySQL, Docker image, `build:vercel`, `wrangler deploy`, vinext dev runtime, MCP and assistant plugin tools at runtime, list sync against a real GitHub repository, the Permissions-label fix in a running build.

## Open questions

1. Before merging: try send, receive and bounce events once with a real Resend and AWS account.
2. Should the self-update keep `mailflare.plugins.json` after all? Today each update costs one extra build and drops `include`.

## Key files

| Area | Files |
| --- | --- |
| SDK | `packages/plugin-sdk/` |
| Host | `src/lib/plugins/` (`host`, `context`, `routes`, `migrations`, `admin`, `usage`, `sync`, `github-list`, `list-utils`), `src/plugins/` |
| Resolver | `scripts/resolve-plugins.mjs`, `scripts/resolve-plugins-utils.mjs` |
| Management | `src/app/(admin)/plugins/`, `/api/admin/plugins`, `/api/v1/plugins`, `src/lib/agent/plugin-tools.ts`, `src/lib/mcp/admin-tools.ts` |
| Tracking | `packages/plugin-tracking/`, `src/app/api/i/[file]/route.ts`, `src/lib/plugins/send-options.ts` |
| Database connectors | `packages/plugin-db-*/`, `src/db/drivers/load.ts` |
| Mail connectors | `packages/plugin-resend/`, `packages/plugin-ses/`, `packages/plugin-sdk/src/{mail.ts,mail-types.d.ts,aws.ts}`, `src/lib/mail-connectors/` |
| Tests | `tests/plugin-list.test.mjs`, `tests/plugin-tracking.test.mjs`, `tests/mail-connectors-missing.test.mjs` |
