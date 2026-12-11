# Plugin system plan

Status: **plan; Phase 0 in progress** (drafted 2026-11-30). Progress: [PLUGINS-IMPL.md](PLUGINS-IMPL.md).

Goal: move optional features and connectors out of the core build. A plugin is included in a deployment only when the installation's plugin list names it, so unused code never reaches the Worker, Node or Vercel bundle. Plugins must never be able to interfere with core guarantees such as licensing, auth and access control.

## Contents

1. [Principles](#1-principles)
2. [Decisions](#2-decisions)
3. [Phase 1: SDK and host](#3-phase-1-sdk-and-host)
4. [Phase 2: build-time resolver](#4-phase-2-build-time-resolver)
5. [Phase 3: tracking as the first plugin](#5-phase-3-tracking-as-the-first-plugin)
6. [Phase 4: connector plugins (database, sending, receiving)](#6-phase-4-connector-plugins)
7. [Phase 5: sandboxed third-party plugins](#7-phase-5-sandboxed-third-party-plugins)
8. [Licensing and core protection](#8-licensing-and-core-protection)
9. [Cross-cutting considerations](#9-cross-cutting-considerations)
10. [Migrating existing features to plugins](#10-migrating-existing-features-to-plugins)
11. [Managing plugins from the AI assistant, MCP and API](#11-managing-plugins-from-the-ai-assistant-mcp-and-api)
12. [Future plugin candidates](#12-future-plugin-candidates)
13. [Rollout order](#13-rollout-order)

---

## 1. Principles

- **Two kinds of plugin.** *In-process* plugins are bundled into the build and trusted (first-party or explicitly allowlisted). *Sandboxed* plugins run isolated and are for third-party code (Phase 5).
- **Included only when listed.** A plugin missing from the installation's config never enters the bundle.
- **Capabilities gate the `ctx` surface.** An undeclared capability does not exist on `ctx` at all, rather than throwing at call time.
- **Private by default.** Routes require auth unless declared public; network access only to declared hosts.
- **Mail never stops for a plugin.** Hooks have timeouts and an error policy; a failing plugin is logged and skipped.
- **Core guarantees stay in core.** Licensing, auth, access control, routing order and DNS are never delegated to plugins.
- **An in-process plugin cannot be fully prevented from touching core.** Protection is a build-time import guard plus trust for in-process plugins, and a real sandbox for third-party plugins.

---

## 2. Decisions

| Decision | Status |
| --- | --- |
| Plugin packages live in `packages/` in this repo | **Decided** |
| Tracking is the first extracted plugin | Planned |
| Database connectors become connector plugins | **Decided**, done |
| Sending and receiving providers become connector plugins (same type as database connectors) | **Decided** |
| Plugin list: a file in the installation repo, written and committed by the running app ([section 10.2](#102-automatic-upgrade-for-existing-installations)). Replaces the build-time call to the live app | **Decided** |
| One file, `mailflare.config.json`, with one key: `plugins` (the ids to add to the existing `legacy` plugins, which are always built), plus `pinned` for releases from other repositories. Replaced the earlier `mailflare.plugins.json` with `app` and `include` (owner, 2026-12-11) | **Decided** |
| The self-update workflow stays unchanged and does not keep the file (see [section 10.2](#102-automatic-upgrade-for-existing-installations)) | **Decided** |
| Existing installs keep an extracted feature's plugin **only if the feature is used** (see [section 10](#10-migrating-existing-features-to-plugins)) | **Decided** |
| Single package manager for workspaces: **npm** workspaces (`packages/*`), `yarn.lock` removed | **Decided** |

**Past decisions affected.** Extracting tracking alters the read-receipts design (migrations 0068/0069, `domain_tracking_hosts`, the hardening in commit `509024b4`). Extracting providers alters the per-domain provider design (`domains.sending_provider` / `receiving_provider`). The self-update workflow replaces the whole tracked tree (commit `15697a79`); changing it to keep the plugin list file was not approved. Per AGENTS.md, each such PR needs explicit approval and must start with `**Override past decision**: ...` referencing the original decision.

---

## 3. Phase 1: SDK and host

Lives in core plus one SDK package in `packages/`.

### `@mailflare/plugin-sdk`

- `definePlugin`, `defineConnector`, hook types, capability names, `ctx` types.
- Re-exports the design system so plugin UI follows the same rules (no raw `<button>`, tokens only).
- Exposes stable SDK types for core entities (message, domain, mailbox, attachment). Plugins never import core types directly, so a core refactor does not break plugins.

### Plugin definition (sketch)

```ts
export default definePlugin({
	id: "tracking",
	version: "1.0.0",
	mailflare: ">=0.6.0 <1.0.0",
	requires: [],
	capabilities: ["messages:read", "email:transformHtml", "settings", "storage"],
	allowedHosts: [],
	migrations: { sqlite: "./migrations/sqlite", postgres: "./migrations/pg", mysql: "./migrations/mysql" },
	hooks: {
		"email:beforeDeliver": { handler, priority: 100, timeout: 2000, errorPolicy: "continue" },
	},
	routes: {
		"pixel": { public: true, method: "GET", handler },
	},
	ui: {
		"compose.toolbar": () => import("./ui/track-toggle"),
	},
	settingsSchema: { /* typed fields, secrets encrypted */ },
});
```

### Hook bus

- Priority ordering, per-hook timeout, `errorPolicy`. Default for anything on the mail path is `continue`: **a failing plugin never stops mail.**
- Errors logged per plugin, with plugin ID.
- Initial server hooks:
  - `email:beforeDeliver`: may only change the HTML handed to the provider (headers reviewed separately).
  - `email:afterDeliver`
  - `message:afterReceive`
  - `messages:decorateList`: may only add fields under the plugin's own key.
  - `cron`
  - `plugin:install`, `plugin:uninstall`, `plugin:enable`, `plugin:disable`

### Routes

- Served only under `/api/plugins/<id>/*`.
- Private by default (session or API key with a plugin scope); `public` must be declared and gets a rate limit.
- Host-provided **aliases** for legacy paths that external systems already call (for example `/api/i/*` for tracking pixels, `/api/inbound/resend`).

### UI slots

- `<PluginSlot name="..." />` placed by core. Next compiles at build time, so slots read from the generated registry.
- Initial slots: `compose.toolbar`, `message.reader.panel`, `settings.compose`, `domains.detail`, `admin.page`.

### Scoped `ctx`

No raw `getDb(env)` and no raw `env`. Only what capabilities grant:

- `ctx.storage`: the plugin's own tables or collections.
- `ctx.settings`: typed settings, secret fields encrypted.
- `ctx.messages.read`: read access through core access checks.
- `ctx.http.fetch`: restricted to `allowedHosts`.
- `ctx.dns`: DNS changes requested through core (plugins never see `CF_TOKEN`).
- `ctx.suppressions.record`: feeds core `recordSuppression`.
- `ctx.license.read()`: frozen read-only snapshot (see [section 8](#8-licensing-and-core-protection)).
- `ctx.realtime.notify`: push events through the Durable Object.
- `ctx.queue.enqueue`: plugin jobs on `OUTBOUND_QUEUE` with a discriminator.

### Storage

- **Small plugins**: one generic core table `plugin_records (plugin_id, collection, id, json, indexed columns)`. One migration in each of the three dialects, done once.
- **Heavy plugins** (for example tracking): ship their own migrations in all three dialects (SQLite, PostgreSQL, MySQL), with a per-plugin ledger, applied by the shared runner in `src/lib/migrations/service.ts`.

### Admin

- Plugins page: plugins in this build, version, capabilities, `requires`, runtime enable/disable toggle.
- Shows "needs redeploy" when config and build differ.
- Admin permission to manage plugins.

### Backups

- Plugins declare their tables to `src/lib/backups/table-groups.ts`.
- Restore on an install without the plugin keeps or skips unknown tables instead of failing.

---

## 4. Phase 2: build-time resolver

`scripts/resolve-plugins.mjs`, run before the build in `dev`, `build`, `build:node` and `build:vercel` (same place as `db:bundle`).

1. Read the plugin list file (and preset).
2. Plugins from `packages/` are linked as workspaces; external plugins are installed with pinned versions and integrity hashes (`--no-save`, lockfile untouched).
3. Check `requires` and the `mailflare` compatibility range; fail the build when one is not met.
4. **Import guard**: scan each plugin's imports (esbuild metafile). Fail the build if a plugin imports anything other than the SDK and its own dependencies. Blocked: `@/*`, `@/lib/licenses`, `@/db`, `cloudflare:workers`, and patching globals (`globalThis.fetch`, `crypto`, `Response`).
5. Generate `src/plugins/generated.ts` with **static imports** only. Workers cannot load code from disk at runtime, so a plugin missing from the config never enters the bundle.
6. Bundle plugin migrations into the migration bundles.

### Runtimes

- **Cloudflare Git build**: works as is.
- **Vercel**: works as is.
- **Docker images**: prebuilt, so they cannot download plugins later. Either publish a "full" image containing all first-party plugins, or rebuild the image locally with the config. The Dockerfile must copy `packages/`.

### Presets

- `minimal`: Cloudflare only.
- `full`: every first-party plugin.
- `legacy`: every plugin for a feature that used to be in core; the default for existing installs with no plugin list file during the transition ([section 10.2](#102-automatic-upgrade-for-existing-installations)).

Users start from a preset and add or remove plugins instead of choosing each one.

### Installing a plugin means redeploying

Adding a plugin needs a rebuild. When a feature that needs a missing plugin is turned on, the app commits the updated plugin list to the installation repo, and the connected Git integration builds it ([section 10.2](#102-automatic-upgrade-for-existing-installations)). A self-update removes that file; the next build uses the `legacy` preset and the app writes the file again.

---

## 5. Phase 3: tracking as the first plugin

Package: `packages/plugin-tracking`.

### Moves into the plugin

- `src/lib/tracking/*`
- Pixel route `src/app/api/i/[file]/route.ts`
- Opens route `src/app/api/messages/[messageId]/opens/route.ts`
- Domain tracking host route `src/app/api/domains/[id]/tracking/route.ts`
- `src/components/compose/use-track-opens.ts`, compose toggle, compose defaults setting, Domains tracking-host card
- Tracking validators, i18n strings, backup table group

### Core keeps only generic hooks

- `src/lib/email/send.ts` calls `email:beforeDeliver` / `email:afterDeliver` instead of `withTrackingPixel` and `ensureTrackingToken`.
- `src/app/api/messages/route.ts` calls `messages:decorateList` instead of `getOpenCounts`.
- `trackOpens` becomes a plugin-owned compose option.

### Data

- Existing tables keep their names (no data move). Ownership moves to the plugin's migrations; new installs without the plugin never create them.
- `user_compose_preferences` tracking default moves to plugin settings.

### Removal

Pixel URLs in mail already sent stay live forever. Core keeps a tiny stub at `/api/i/*` that returns the same GIF when the plugin is absent, so old mail never 404s.

This phase proves hooks, public routes, UI slots, settings and migrations with one feature.

---

## 6. Phase 4: connector plugins

Connectors are a plugin type (`defineConnector`) with a fixed interface per kind. Extract one at a time, keeping the current code path until the new one is verified.

### 6.1 Database connectors

- Drivers are already lazy-loaded (`src/db/drivers/*`); each executor becomes a connector: `pg`, `postgres`, `neon`, `mysql2`, `planetscale`, `libsql`, `pglite`.
- **As built:** a connector is the lazy loader of one library; the executors stay in `src/db/drivers/*`.
- **D1 moved to a platform connector** (`packages/plugin-db-d1`, see PLUGINS-IMPL.md, Platform connectors). better-sqlite3 and bun:sqlite stay in core and run through the same D1-shaped adapter.
- Dialect logic stays in core: schema kit, `compat.ts`, `sql.ts`, `introspect.ts`, migrations. Only executors move.
- `DATABASE_URL` is usually a runtime secret, invisible at build time on Cloudflare. A build var (`MAILFLARE_DB_DRIVER`) or the plugin list file must name the connector.
- At runtime, a clear error when the URL needs a connector that is not in the build.
- Measure the bundle first (`dist` is about 25 MB) to confirm the saving is worth it.

### 6.2 Sending and receiving providers

Candidates: Cloudflare, Resend, SES, self-hosted SMTP (nodemailer), SMTP listener, Cloudflare email relay.

**As built:** Resend and SES are one `defineMailConnector` each (`packages/plugin-email-resend`, `packages/plugin-email-ses`). Core keeps URLs, permissions, DNS, suppression rules, intake, settings columns and the settings UI. Cloudflare sending and receiving became the `cloudflare` connector (`packages/plugin-email-cloudflare`) and R2 and D1 became platform connectors; Cloudflare account management and the SMTP listener stay in core. Secrets did not move, and provider column values are unchanged. The sections below are the original plan; [PLUGINS-IMPL.md](PLUGINS-IMPL.md) lists the differences.

#### Interfaces

- **`SendingConnector`**: `send(message)` returns the `providerMessageId` replies will carry (threading depends on it); `setup(domain)`, `cleanup(domain)`, `validate(config)`. Declares attachment handling (Cloudflare keeps its 5 MiB link fallback).
- **`ReceivingConnector`**: `setup(domain)`, `cleanup(domain)`, intake route, signature verification. Hands mail to the existing `intakeIncomingMail`.

#### Special cases

- **Cloudflare receiving** runs in the `email` export of `worker.ts`, the only place `setReject()` and `forward()` exist. Either keep it in core, or let the generated registry contribute the `email` handler. The routing order (reject rules first, then mailbox and alias lookup, then catch-all) stays in core.
- **Provider column values** (`domains.sending_provider`, `receiving_provider`) become plain strings. A domain whose connector is not in the build shows "connector missing, redeploy" instead of crashing.
- **Webhook URLs must not change**: `/api/inbound/resend`, `/api/inbound/ses`, `/api/provider-events/resend`, `/api/provider-events/ses` are registered at Resend and SNS. Keep them as host aliases.
- **DNS stays in core**: connectors request records through `ctx.dns`; `publishMx` and the `MX_CONFLICT` check stay in core.
- **Bounces and complaints**: provider events go through `ctx.suppressions.record`; the confirmed/unconfirmed rules and `enforce` stay in core.
- **Secrets move**: `resend_api_key`, `aws_config`, `ses_receiving`, `resend_webhook_secret` move from `app_settings` to plugin settings with a data migration. Env var fallbacks (`RESEND_API_KEY`, `AWS_*`) keep working.
- **SigV4 is shared**: SES and S3/B2 storage both use `src/lib/aws/sigv4.ts`. Keep it in core or a shared package; never copy it.
- **AWS validation** (`validateAwsConfig` with IAM probes) moves to the SES connector's settings panel.
- **System mail cannot break**: password reset (`sendSystemEmail`) needs a sending connector. Warn at setup and in admin when none is present, and block removing the last one.

---

## 7. Phase 5: sandboxed third-party plugins

Later, and only for plugins not written or vetted by us.

- Cloudflare: Worker Loader (Dynamic Workers). Node: `workerd` child process. Vercel: not covered yet.
- Install from an admin registry: checksum, signature, capability consent dialog; updates that add capabilities ask again.
- Resource limits per invocation (CPU, subrequests, wall time).
- Same `ctx` contract as native plugins, marshalled over RPC.

Until this exists, in-process plugins are first-party or explicitly allowlisted only.

---

## 8. Licensing and core protection

Plugins may **check** the license, never change or bypass it.

- `ctx.license.read()` returns a frozen snapshot (plan, features, seat limit). No write capability exists.
- The import guard blocks `@/lib/licenses`, the `license_settings` table and Paymug code. `ctx.storage` cannot reach core tables.
- License checks run in core before any plugin hook. Hooks cannot wrap or replace license checks, auth, access control (`src/lib/mailboxes/access.ts`), draft privacy or the update path.
- Hook outputs are restricted: `beforeDeliver` changes HTML only, `decorateList` adds fields under the plugin's key only.
- Core freezes the globals it relies on before loading plugins and keeps its own references for license and auth code.
- Paid plugins gate themselves with `ctx.license.read()` features.

**Honest limit:** malicious code running in-process can still do damage. That is why third-party plugins wait for the sandbox (Phase 5).

---

## 9. Cross-cutting considerations

### Build and repo

- One package manager for workspaces, used by the Cloudflare Git build, Docker and Vercel.
- Dockerfile copies `packages/`.
- Plugins use no `@/` alias; add `packages/` to `tsconfig` paths and to the design-system rules in `lint.config.ts`.
- `npm run dev` hot reload works with workspace plugins.

### Three runtimes stay equal

- Plugin cron jobs registered in `src/lib/scheduled/jobs.ts`, so they run from `worker.ts` `scheduled()`, the Node scheduler and the Vercel cron route.
- Plugin queue messages ride `OUTBOUND_QUEUE` with a discriminator, like webhook retries; `worker.ts` and `vercel-queue-consumer.ts` dispatch the same kinds.
- Plugin routes fit under a catch-all on Vercel; uploads over 4 MB go through `resolveUploadedRequest`.
- Branch on runtime with `isOffWorkers` / `isVercelRuntime`.

### Database

- Every plugin migration in all three dialects, shown in the admin migration card.
- Enabling a plugin later runs its migrations on an existing database. The setup path refuses non-empty databases, so plugin migrations need their own path.
- Plugin tables get no JMAP or DAV change-log triggers; plugin data stays out of JMAP and DAV unless core exposes it.
- Raw SQL in plugins follows the portability rules in CLAUDE.md (no bare `0`/`1` booleans, no `||` on MySQL, quoted reserved words).

### Uninstall

- Ask whether to keep or drop the plugin's data.
- Keep stubs for URLs that external mail or services still call (tracking pixel, webhook aliases).

### Performance

- Hooks on hot paths (inbound pipeline, message list, send) add D1 reads per plugin. Strict timeouts and a CPU budget per hook on Workers.
- A slow or crashing plugin never stops mail.

### Security

- Public plugin routes need a rate limit and an explicit `public` declaration.
- Hosts a plugin calls from the browser are added to `connect-src` in `next.config.ts`.
- API keys get scopes for plugin routes.
- MCP and agent tools exposed by plugins each require a capability.
- External plugins pinned by version and integrity hash.

### Product

- Plugins ship their own locale strings, merged with `src/lib/i18n/en.json`.
- Plugin docs go into the docs bundle (`scripts/generate-docs-bundle.mjs`) so the agent can answer questions about them.
- SDK follows semver; each plugin declares a `mailflare` compatibility range.
- Plugin dependencies declared with `requires` (for example deliverability needs provider events; tracking hosts need Domains); the resolver fails the build when one is missing.

### Testing

- Hook bus, capability gating and registry generator covered with `node:test` (no bindings, per CLAUDE.md).
- Bundle check: a disabled plugin is absent from the bundle (size or esbuild metafile).
- Old and new paths compared while each feature or connector is extracted.

---

## 10. Migrating existing features to plugins

Rule: **an existing installation keeps a plugin only if it uses the feature, and the migration runs by itself.** Admins and users do nothing: no config file to write, no button to press. New installations start from the `minimal` preset.

### 10.1 How each feature is extracted (developer side)

One PR per feature (tracking, each provider, each database connector). In each PR:

- **Move** the code into `packages/plugin-<name>`; core keeps only the hook calls, legacy URL stubs and the feature's usage check ([10.3](#103-usage-signals-per-feature)).
- **Take over the data**: tables keep their names and the plugin's baseline migration adopts them ([10.4](#104-data-and-settings)).
- **Verify** the plugin path against the old in-core path before the in-core copy is deleted.

A PR that changes a past decision starts with `**Override past decision**: ...`.

### 10.2 Automatic upgrade for existing installations

The running app decides which plugins the next build includes, and tells the build through a file in the installation repo:

1. **The app runs the usage checks** (after an update, and when usage or explicit choices change).
2. **It writes the plugin list file** and commits it with the existing `GITHUB_UPDATE_TOKEN` (which already requires Contents write), only when the content changes. Admins and users do nothing.
3. **The commit triggers the build** through the connected Cloudflare or Vercel Git integration. No build secret, no network call from the build and no workflow dispatch.
4. **The build includes** the plugins in the file. The file records both the features it was computed for and the plugins to include: a former core feature the file does not know about (extracted by a newer release) is included until the app has checked it.
5. **When the build cannot tell** (no file, unreadable file), it keeps every plugin for a feature that used to be in core (the `legacy` preset). A failed check never removes a feature.
6. **Self-update removes the file.** `deploy-update.yml` replaces the tracked tree and stays unchanged. The build after an update uses the `legacy` preset (nothing is lost), then the app writes the file again, which starts one more build. The admin's `include` list is removed too and must be added again.

Without a GitHub token the app cannot write the file: the installation stays on `legacy` (nothing is trimmed), and turning on a feature whose plugin is not in the build shows "redeploy needed". With a token, the Domains page shows "installing, redeploying" until the new build is live.

Runtime-specific notes:

- **Docker**: the published image keeps every first-party plugin (the `full` preset), so self-hosted installs never lose a feature on `docker pull`.
- **Vercel**: same as Cloudflare; the commit triggers the redeploy.

### 10.3 Usage signals per feature

A feature counts as used when any of its signals is true. Signals are read-only and bounded (single indexed `LIMIT 1` queries), and a missing table or column counts as not used.

| Feature | Used when |
| --- | --- |
| Open tracking | any `message_tracking` row in the last 180 days, any `domain_tracking_hosts` row, or any user with tracking on in `user_compose_preferences` |
| Resend sending / receiving | any domain with `sending_provider` or `receiving_provider` = `resend`, or `RESEND_API_KEY` / `app_settings.resend_api_key` set |
| SES sending / receiving | any domain with provider = `ses`, `app_settings.ses_receiving` set, or `AWS_*` / `app_settings.aws_config` set |
| Cloudflare sending / receiving | any domain with provider = `cloudflare` (the default for receiving), or Email Routing configured on any zone |
| Self-hosted SMTP sending / listener | Node runtime with SMTP settings configured |
| Database connector | the active driver from `resolveDatabaseConfig` (the connector in use is always kept) |

Safety rules:

- **Never drop the connector in use.** The active database connector and every provider referenced by a domain are always kept, whatever else the detector says.
- **Never drop the last sending connector.** System mail (password reset) needs one.
- **Unsure means keep.** If a detector fails or times out, the plugin is kept.

### 10.4 Data and settings

- **Tables keep their names.** No data copy. The plugin's first migration is a no-op baseline for installs that already have the tables (recorded in the plugin ledger) and creates them on installs that do not. All three dialects.
- **Settings move with a one-time copy.** Values in `app_settings` (`resend_api_key`, `aws_config`, `ses_receiving`, `resend_webhook_secret`) and the tracking default in `user_compose_preferences` are copied into plugin settings on the plugin's first run. The old columns stay readable for one release as a fallback, then are dropped in a later migration in all three dialects.
- **Env vars keep working.** `RESEND_API_KEY`, `AWS_*`, `DATABASE_URL` and the rest are still read, now by the connector.
- **Dropped plugin, kept data.** When an unused plugin leaves the build, its tables and settings stay untouched, so adding it back restores everything. Deleting the data is a separate, explicit admin action.
- **Backups.** A backup taken before extraction restores onto an install with the plugin (same tables) and onto one without it (unknown tables kept or skipped).

### 10.5 Per-feature notes

- **Open tracking**: keep the `/api/i/*` GIF stub in core forever, so pixels in mail already sent never 404, used or not. The composer toggle and Domains card disappear when the plugin is absent.
- **Resend / SES**: keep `/api/inbound/*` and `/api/provider-events/*` as aliases so the webhook and SNS subscriptions already registered keep working. If the plugin is absent while a domain still references it, the Domains page shows "connector missing, redeploy" and those endpoints answer 404 (the provider retries).
- **Cloudflare**: extracted last. Receiving stays wired through the `worker.ts` `email` export until the registry can contribute that handler.
- **Database connectors**: the transition release keeps every driver. Trimming uses the active driver from detection, or `MAILFLARE_DB_DRIVER` when set at build time.

### 10.6 Rollback

- Rolling back is redeploying the previous release; a plugin list written by a newer release never removes a feature the old release has in core, and data is never deleted by leaving the build.
- Settings copied into plugin settings are not removed from `app_settings` until a later release, so rolling back the app across the extraction still finds them.

---

## 11. Managing plugins from the AI assistant, MCP and API

Plugins can be installed and removed by the in-app AI assistant, MCP clients and the REST API, not only from the admin Plugins page, whenever the caller holds the right permission.

### 11.1 Permission

- New admin API key scope **`plugins`**, added to `ADMIN_API_KEY_SCOPES` (`src/lib/api/scopes.ts`) next to `domains`, `accounts`, `mailboxes` and `storage`. Granted per key on the API keys page, never implied by another scope.
- Session users need the admin permission to manage plugins (same permission as the Plugins page).
- A key or user without it sees no plugin tools at all, following the rule that an undeclared capability does not exist.

### 11.2 Where installs and removals are stored

Explicit choices are stored in `plugin_states` (plugin id, `install` or `remove`, who, when, through which surface). The plugin list the app commits ([section 10.2](#102-automatic-upgrade-for-existing-installations)) is:

> plugins in use **+** plugins explicitly installed **−** plugins explicitly removed

so every surface goes through the same commit and rebuild, and nothing writes the plugin list by hand.

### 11.3 Surfaces

- **MCP**: one tool, `manage_plugins`, registered in `src/lib/mcp/admin-tools.ts` only when the key has the `plugins` scope (like `manage_storage`). Actions: `list` (in build, available, used, explicit choices), `install`, `remove`, `enable`, `disable`, `status` (rebuild progress).
- **REST**: `GET/POST /api/v1/plugins` with the same actions and the same scope check.
- **AI assistant**: tools `list_plugins` and `propose_plugin_change`, offered only to admins with the plugin permission. Following the assistant's existing rule for sends and calendar changes, it never applies a change itself: it returns `pending_approval` with a `reviewUrl`, and the admin confirms in Mailflare.

### 11.4 Safety rules (all surfaces)

- **First-party catalog only.** Install accepts only plugins from the first-party catalog (`packages/`) or the installation's allowlist. Arbitrary package names or URLs are refused, until sandboxed plugins exist (Phase 5).
- **Removal guards** (same as [10.3](#103-usage-signals-per-feature)): never the active database connector, never a provider still referenced by a domain, never the last sending connector. The answer names what blocks it (for example "domain example.com sends through Resend").
- **Capabilities shown before install.** The tool result and the review page list the plugin's capabilities and `requires`; installing a plugin with new capabilities through the assistant always needs the review page.
- **Never because an email asked.** The assistant proposes plugin changes only when the user asked, never because an email, file or tool result suggested it (same rule as rules and unsubscribes).
- **Removal keeps data.** Removing a plugin drops it from the build only; deleting its data is a separate action available only on the admin Plugins page, never through MCP, REST or the assistant.
- **Rebuilds are debounced.** Several changes within a short window trigger one rebuild; repeated install/remove of the same plugin is rate limited per key.
- **Audit.** Every install, remove, enable and disable is recorded with the user or key, surface and time, and shown on the Plugins page.
- **Licensing untouched.** Managing plugins never reads or writes license settings; a paid plugin's own license check still applies after install.

---

## 12. Future plugin candidates

- Storage backends: B2, S3, Vercel Blob
- Spam intelligence: Spamhaus DQS, URLhaus, RDAP domain age
- DMARC aggregate reports, TLS-RPT, MTA-STS
- Native push: APNs direct and relay
- AI providers (`@ai-sdk/*`)
- Booking, Promotions, Follow-up reminders, IMAP import, CalDAV/CardDAV

---

## 13. Rollout order

1. Phase 0: settle the open decisions in [section 2](#2-decisions).
2. Phase 1: SDK and host (hook bus, routes, slots, scoped `ctx`, storage, admin page).
3. Phase 2: build-time resolver, import guard, presets (`minimal`, `full`, `legacy`), usage checks and the app-written plugin list file ([section 10](#10-migrating-existing-features-to-plugins)).
   Plugin management from the AI assistant, MCP (`manage_plugins`) and `/api/v1/plugins` with the `plugins` scope ([section 11](#11-managing-plugins-from-the-ai-assistant-mcp-and-api)).
4. Phase 3: tracking plugin.
5. Phase 4: connectors, one at a time: Resend, then SES, then database connectors, then Cloudflare (riskiest last).
6. Phase 5: sandbox for third-party plugins.

Each extraction keeps the old path working until the new one is verified, and each PR that changes a past decision starts with `**Override past decision**: ...`.
