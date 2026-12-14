# Plugin system: implementation log

Progress log for [PLUGINS.md](PLUGINS.md). Update it at the end of every session and in every PR.

Last updated: 2026-12-10 (session 4). Branch: `plugin-impl`, last commit `fa31a591`. Committed locally; not pushed, not merged, not deployed.

## Start here

1. Read PLUGINS.md, `CLAUDE.md`, `AGENTS.md`, then this file.
2. Phases 0 to 4 and apps as plugins are built. **Next:** [Plan to finish](APP-PLUGINS.md#plan-to-finish) in APP-PLUGINS.md: Stage A (ship this branch), Stage B (backup and restore), Stage C (plugins released on their own), each with work, tests and what finished means. Read its [Goals](APP-PLUGINS.md#goals) first.
3. Merging to `main` deploys. Confirm with the owner first.
4. Schema changes go in all three dialects. UI uses `@/design-system` (plugins: `@mailflare/plugin-sdk/ui`).
5. Apps as plugins (Email, Calendar, Booking, Drive, Contacts, Calls) is a separate workstream, planned in [APP-PLUGINS.md](APP-PLUGINS.md). Layers, registers, system mail, the check page and versions are decided there (2026-12-10). Built in sessions 2 to 4; see [Apps as plugins](#apps-as-plugins-session-2) and [App tables](#app-tables-session-4).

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
| Phase 4: Cloudflare platform connectors (email, R2, D1) | Done; see [Platform connectors](#platform-connectors) | `fa31a591` |
| Phase 5: sandbox | Deferred by the owner | |
| Apps as plugins (APP-PLUGINS.md): packages, registers, protocols, tools | Done; see below | `fa31a591` |
| App tables: own migrations, Remove data | Done; see below | `fa31a591` |
| Stage A: landing app, Email off, Booking without Calendar, Remove data clears DAV rows, docs | Built on `plugin-impl`; see [Stage A](#stage-a-session-5). Existing-install test and real-account checks wait for the owner | see below |
| Stage B: backup and restore per app | Built on `plugin-impl`; see [Stage B](#stage-b-session-5). By-hand screen checks wait for the owner | see below |
| Stage C: plugins released on their own | Built on `plugin-impl`: SDK host surface, every app isolated, single-app code moved into the apps, Email data removable, pins, fetch, releases, upgrade and downgrade, self-update fix, import rule. Not checked: MySQL, D1, a real external plugin repository. See [Stage C](#stage-c-session-5) | see below |

## Owner approvals

- Tracking, mail providers and database drivers may move to plugins; mail and database defaults stay Cloudflare.
- Local builds, type check, lint, tests and dev server may run without asking; commit each finished step on `plugin-impl`. No deploys, pushes or merges.
- ~~`.github/workflows/deploy-update.yml` must **not** change~~. **Override past decision** (owner, 2026-12-11): it may change so `mailflare.config.json` survives a self-update (APP-PLUGINS.md, Stage C).
- One list file, two keys. Existing installs keep a plugin only if the feature is used, applied automatically.
- Stop after Phase 4. (Later approved: apps as plugins, and Stages A to C in APP-PLUGINS.md, all finished before one pull request to `main`.)

## Mail connectors

- `packages/plugin-email-resend` and `packages/plugin-email-ses` hold the provider logic and export `./mail` (`defineMailConnector`).
- Core keeps the same URLs, permission checks, DNS, suppression rules, intake, settings columns and the Domains page UI. It reaches a connector through `src/lib/mail-connectors/` (`registry.ts`, `host.ts`).
- A connector sees only a `MailHost`: its declared env names and `app_settings` columns, DNS, saved provider states, intake, suppressions, the bucket and system mail.
- Without the connector, its webhooks answer 404 (the provider retries), status reads are empty, and sending or setup says to install it on Admin → Plugins and redeploy.
- Catalog kind `provider`: no on/off switch, never removed while a domain, env var or saved credential uses it.
- **Cloudflare is a connector too** (`packages/plugin-email-cloudflare`, provider `cloudflare`): see [Platform connectors](#platform-connectors).
- **The SMTP listener stays in core** (port 25 and the signed `/api/inbound` relay webhook). Sending over SMTP goes through the same `cloudflare` connector, because it sends through the platform's `EMAIL` binding, which the self-hosted runtime implements with nodemailer.
- The signed AWS client (`src/lib/aws/{client,sigv4,xml}.ts`) stays in core because object storage uses it; the SDK re-exports it as `@mailflare/plugin-sdk/aws`.

## Platform connectors

**Naming:** packages are `plugin-<type>-<service>` (`plugin-email-cloudflare`, `plugin-storage-r2`, `plugin-db-d1`, `plugin-db-postgres`), and the plugin id is the same without `plugin-`. `plugin-tracking` is a feature, not a service, so it has no type.

**Override past decision**: "Cloudflare stays in core" (this file, Mail connectors; PLUGINS.md §6.1 "D1 ... stay in core" and §6.2 "Cloudflare and SMTP stay in core"; commits `8abfe2710`, `1b4be25a6`). The owner approved moving Cloudflare email, R2 and D1 into plugins.

| Plugin | What it holds | How core reaches it |
| --- | --- | --- |
| `storage-r2` (`packages/plugin-storage-r2`) | Serves the Worker's `BUCKET` binding | `withStorage` (`src/lib/storage/index.ts`) calls `findStorageConnector("r2")` when no B2/S3 bucket is configured, on Workers only |
| `db-d1` (`packages/plugin-db-d1`) | The drizzle D1 adapter, read-replica sessions and the bookmark cookie | `createDb` (`src/db/index.ts`) calls `d1Connector().createDrizzle`; `worker-utils.ts` calls `openReadSession` and `withBookmarkCookie` |
| `email-cloudflare` (`packages/plugin-email-cloudflare`) | Sending through the `EMAIL` binding; wraps the live `ForwardableEmailMessage` of the `email` export | `sendThroughProvider` looks the connector up like Resend and SES; `worker.ts` `email` calls `connector.inbound.adapt` and core's `handleIncomingMail` (`src/lib/email/incoming-handler.ts`) |

- New SDK entry `@mailflare/plugin-sdk/platform` (`defineStorageConnector`, `defineD1Connector`); the resolver writes `src/plugins/generated-platform.ts` for packages that export `./platform`.
- `MailConnector` gained `bindings` (reachable as `host.bindings`) and `inbound` (an `IncomingMailAdapter`). `ConnectorProvider` now includes `cloudflare`.
- All three are `legacy: true` and kind `provider`, so existing installs keep them and the admin page cannot remove them while in use. `db-d1` is also required whenever the build's database is not an external driver (D1, better-sqlite3, bun:sqlite), because the self-hosted SQLite file is D1-shaped and runs through the same adapter.
- A Worker build without `storage-r2` fails with "The Cloudflare R2 connector is not in this build" unless B2 or S3 is configured; without `email-cloudflare` the `email` export throws, so senders retry; without `db-d1` the first query fails the same way.
- **SMTP and IMAP are per-domain providers** (`plugin-email-smtp`, `plugin-email-imap`; not `legacy`, so a build includes them only when listed in `mailflare.config.json` or the `full` preset). They are set through environment variables, so there is no migration (the provider columns are plain text): `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURITY` (`tls`, `starttls`, `none`), `SMTP_USER`, `SMTP_PASSWORD`, and `IMAP_HOST`, `IMAP_PORT`, `IMAP_SECURITY`, `IMAP_USER`, `IMAP_PASSWORD`, `IMAP_MAILBOX`. One server and one mailbox serve every domain that chooses them. IMAP reads all folders unless `IMAP_MAILBOX` names one, and saves sent mail to the server's Sent folder on the next five-minute poll; drafts, flags, moves and deletes are not written back.
  - Both use `host.connect` (core `src/lib/mail-connectors/socket.ts`: `cloudflare:sockets` on Workers, `node:net`/`node:tls` elsewhere) and write their own small clients, so nothing needs `nodemailer` on Workers. A password is never sent without TLS.
  - SMTP (`email-smtp`) builds the MIME itself (`mime.ts`) and returns the Message-ID it generated. The self-hosted `SMTP_URL` sender behind the `cloudflare` choice is separate and unchanged.
  - IMAP (`email-imap`) has no webhook, so the connector has a new `poll` hook. The "Mail polling" job (`src/lib/mail-connectors/poll.ts`, every five minutes) calls it while a domain receives through IMAP. It reads the mailbox with `EXAMINE` (never changes flags), keeps `{ uidValidity, lastUid }` in `imap-state/cursor.json` in the bucket, moves the cursor after each message, fetches at most 25 per run, skips messages over 25 MiB, and only fetches mail that arrives after the first run. Recipients come from `X-Original-To`, `Delivered-To`, `To` and `Cc`, and each goes through `intakeProviderMail` for domains whose receiving provider is `imap`. Choosing IMAP never touches DNS or MTA-STS (`setupReceiving` returns early for it), and the mailbox must catch all mail for the domain.
  - Status for both is a connection check on the Domains page (`/api/domains/[id]/smtp-check`, `imap-check`, saved like other provider states).
- **Stays in core on purpose:** Cloudflare account management (zones, DNS, Email Routing rules and catch-all, `src/lib/cloudflare-api.ts` and `src/lib/domains/*`), because it uses the account credentials and the domain pages, and the D1 migration ledger and bootstrap (`d1_migrations`). The `cloudflare` connector's `receiving` and `sending.remove` are empty for that reason. Moving that management behind a connector is the next step.
- B2, S3, the self-hosted file bucket and Vercel Blob stay in core; the R2 connector is the first of the storage connectors, and they could follow it.
- The D1 session test (`tests/worker-d1-session.test.mjs`) now takes the cookie and path rules from the connector.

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
| Database connectors | Only the library loaders moved; executors and dialect logic stay in core. Connectors cannot be disabled, only removed from a build, never the active one. D1 is a platform connector (above) |
| List sync | Runs on Workers and Vercel, not on the self-hosted server |
| Docker | `full` preset. Pinned plugins are downloaded in the `deps` stage (git installed) before `npm install`, and `external/` is copied to the runtime image; host `external/` is ignored by `.dockerignore`. Image build with a pinned plugin: see Release checks |
| Rollout order | Database connectors done before mail providers |
| Mail connector shape | One connector with `sending`, `receiving`, `routes` and `queries` instead of separate `SendingConnector` and `ReceivingConnector` |
| Mail secrets | **Not moved.** They stay in `app_settings`; no data migration, rollback stays safe |
| Mail settings UI | Stays in core (Domains page, AWS credentials panel) |
| Provider column values | Unchanged (typed `resend` and `ses`), so a third-party mail connector is not possible yet |
| Not built | `ctx.dns` for feature plugins (mail connectors use `MailHost.dns`), external plugin installation (and Tailwind `@source` lines for it) |
| i18n | New `plugins.*` keys are English only. Read-receipt strings (all locales) moved into the plugin |

## Self-update and the list file

The unchanged update workflow replaces the tracked tree, so an update would remove `mailflare.config.json`. That build uses `full` (changed from `legacy`, approved by the owner on 2026-12-10; see APP-PLUGINS.md), and the runtime check shows only what the admin turned on; then the app writes the file again: one extra build per update. Installations without `GITHUB_UPDATE_TOKEN` keep building `full`.

**Override past decision** (owner, 2026-12-11): the list file is now `mailflare.config.json` (was `mailflare.plugins.json`) and holds only `{ "plugins": [] }` (was `include` and `app.known`/`app.plugins`): `plugins` are the ids to build, empty means every plugin, unknown ids warn, and the pinned releases moved to `pinned`. `nextListFile(current, wanted)` writes `{ plugins, pinned }`. It is committed once as a starting point, then listed in `.gitignore`, so the installation's copy is its own and an update never replaces edits to it. The file stays tracked in an installation that already has it (git keeps tracking an ignored file it already tracks), so the update workflow still restores it and Admin → Plugins still commits to it.

**Override past decision** (owner, 2026-12-11): the list file is now `{ "plugins": { "<name>": "1.2.3" } }`, each plugin at one exact version, replacing `{ "plugins": [ids], "pinned": { id: { repo, version } } }` (the line above and Stage C item 5). A name without an owner is the repository of that name in the main organization (`coworkinc`); `owner/name` is that GitHub account. Listed plugins that Mailflare does not ship in `packages/` are downloaded; a shipped plugin must be listed at the shipped version (two copies of one npm workspace cannot coexist), else the build stops naming both versions. The first shape (a list of ids) is still read. Plan for the move to the organization: [move.md](move.md).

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

## Apps as plugins (session 2)

Built (`fa31a591`):

- **Resolver:** kind `app`, `required`, `legacy`; version ranges (`^`, `~`, maps for `requires`/`uses`); a missing or unreadable list file builds `full`; an app may only require apps; duplicate page/route claims and system routes are refused; storage connector forced unless the runtime or B2/S3 supplies it.
- **Packages:** `plugin-app-email`, `-calendar`, `-booking`, `-drive`, `-contacts` (all `legacy`), `-calls` (new; off by default at first, on like the rest since 2026-12-12) and `plugin-calls-jitsi` (provider). Each app package holds a manifest (`mailflare.app`: href, label, icon, order, routes, pages).
- **Gating:** `appGate` wraps 31 route handlers (404 when the app is off or not built), `/api/apps` feeds the menu, `AppPageGate` guards pages. Admin → Plugins can switch apps (not `required`, not the last app, not with dependents on).
- **Registers:** `setup.checks`, `account.events` types in the SDK; `account.setup` runs strictly in order with undo (`src/lib/registers/account-setup.ts`), used by first-run signup (booking username, domain, personal mailbox owned by `app-email`).
- **System mail:** `SYSTEM_EMAIL_FROM` and `CF_/RESEND_/SES_/SMTP_SYSTEM_EMAIL_FROM`; the old guess is the fallback and the System page warns while it is in use.
- **Admin → System:** versions, compatibility, update status (upstream `package.json`, cached), checks from core and plugins.
- **Calls:** `meeting_links` table (three dialects, backups), `ensureMeetingLink` (idempotent by `requestId`), Calendar editor toggle with retry, held invites on provider failure, Jitsi provider, admin settings page.
- **Cloudflare video provider (2026-12-11, owner asked for it; written, not run):** `plugin-calls-cloudflare` makes RealtimeKit meetings (`CF_VIDEO_TOKEN` else `CF_TOKEN`, `CF_ACCOUNT_ID`, `CF_VIDEO_APP_ID`, optional `CF_VIDEO_PRESET`). RealtimeKit has no hosted join page, so the package ships its own guest page (`./pages`, thin entry `src/app/calls/[id]/page.tsx`) and a public plugin route `POST /api/plugins/calls-cloudflare/join` (20 per minute) that adds a guest and returns the pass; the browser loads `@cloudflare/realtimekit` and `-ui` only after joining. `/calls/<id>` gets its own security headers (`getGuestCallHeaders`: camera, microphone, screen share, wider connect sources). A `setup.checks` entry shows on Admin -> System. Calls (owner, 2026-12-11): everything the user sees is **Calls**: the page `/calls`, the guest page `/calls/<id>`, the API `/api/calls/*` and the admin page Admin → System → Calls (plugin ids are `app-calls`, `calls-cloudflare`, `calls-jitsi`; the `meeting_links` table keeps its name. The ids were renamed from `app-video-calls`, `video-cloudflare`, `video-jitsi`, so a saved on/off choice or leftover plugin data under the old id is not found and the app starts off again). A room is voice or video, chosen by its creator (`video` in `VideoRoomRequest`, default true); the Cloudflare provider signs it into the address (`?m=v|a&s=<HMAC>`, `CF_VIDEO_SECRET` else the token) and the join route enforces it, with an optional audio-only preset (`CF_CALL_PRESET`). The guest page is a custom call screen on the RealtimeKit client SDK (grid that keeps 16:9 tiles and at most four columns, bar with mic, camera, hand, present, leave, right panel with details, people, chat, settings); it replaces the UI-kit widget. Not run in a browser; no captions, recording or breakout rooms. The RealtimeKit app is chosen or created on the Calls settings page (2026-12-11): the Cloudflare plugin declares a `settingsSchema.appId` and primary-admin plugin routes `GET/POST apps`, `PUT app` (Cloudflare `GET/POST /realtime/kit/apps`), and exports a `settings` screen that the Calls settings page shows through `AppSlot` for the chosen provider (`VideoProvider.pluginId`); `VideoHost.settings()` hands the saved values to the provider. `CF_VIDEO_APP_ID` still wins when set. Not run against Cloudflare. Settings moved (owner, 2026-12-11): the Admin → Calls page is gone; each app can ship a `settings` screen (`./pages`) that Admin → System → app (`/system/[appId]`) shows under the app's on/off switch, and `/api/calls/settings` answers while the app is off (it is not behind `appGate`, only checks the app is in the build). The apps-menu entry for Calls now opens that page (admins only). Gaps: never run against a real account; no way to end a meeting at Cloudflare (cancel kicks everyone out, a link can rejoin); a timed-out retry can leave one unused meeting; the plugin is not in `mailflare.config.json`; UI strings English only. User doc: `docs/calls-cloudflare.md`.

**App code now lives in the packages (session 2, later).** Each app package holds its API handlers (`src/routes/`), screens and layouts (`src/pages/`, `src/components/`), exported as `./routes` and `./pages`. The files left in `src/app` are thin entries that hand over through generated registries (`src/plugins/generated-app-routes.ts`, `generated-app-pages.tsx`, written by the resolver for the apps in the build). `appRoute` answers 404 and `AppPage` shows the "not available" notice when the app is not in the build. Proven by a build without Contacts, Calendar, Booking and Drive: their handler strings are absent from `dist`.

Decisions made while doing this (owner to confirm):
- **Apps may import the system layer (`@/…`) and core's npm dependencies.** Plugins still may not. Core may not import an app package except through the generated files (`tests/app-gate.test.mjs` checks it). One app may use another it `requires` through that app's `./shared` export (Booking uses Calendar's sidebar).
- **What stayed in core as shared system code:** the services in `src/lib` (contacts, calendar, booking, drive, mail), the reader, composer, message list and sidebar components, `drive-upload` (Settings uses it), the mailbox/send/attachment helpers and API types core imports, DAV/CardDAV, JMAP, MCP and the assistant. Moved to core on purpose: the message reader helpers (`src/lib/email/reader/`) and `MessageDetailPage` (`src/components/messages/`), because the message list imports them.
- **Email:** moved its API routes (`messages`, `send`, `drafts`, `folders`, `mailboxes`, `follow-ups`, `templates`, `subscriptions`) and the mail folder screens plus the dashboard layout. `mailboxes` is no longer a reserved system route. The Email app is no longer required: the required thing is a mail provider that can send (`sends: true` on email-cloudflare/resend/ses/smtp; a build refuses to start without one). Providers `use` the Email app instead of requiring it.
- Lint: screens moved into app packages keep warning-level design-system rules (as they had in `src/app`), `packages/**` plugins keep error level.

**Registers now wired (session 3).** `src/lib/apps/registers.ts` is the system side:
- `app.jobs`: apps register timers (`frequent`, `spaced` = every five minutes, `daily`); `runAppJobs` runs only apps that are built and on, each job in its own try/catch. `src/lib/scheduled/jobs.ts` calls it; the old app-owned entries (trash retention, follow-ups, reminders, promotions backfill, JMAP retention, raw sweep, Drive trash, contact seeding) now live in the app packages' `index.ts`.
- `account.events` (`user.deleted`, `user.transferred`): `purgeAccount` fires `user.deleted` before the user row goes; `transferAccountData` fires `user.transferred`. Email cleans routing and raw/attachment objects, Drive its files, Calendar and Drive hand data over (`src/lib/accounts/app-cleanup.ts`). A failing handler never stops the others or the purge: it is logged and kept for 30 days (plugin storage `$core`/`cleanup-failures`), shown as a warning on Admin → System. No automatic retry (the user row and its cascades are gone), so leftovers need removing by hand.
- `services`: `getService(env, "calendar.v1")`. Calendar offers `busyChecker` and `bookEvents` (`packages/plugin-app-calendar/src/system/lib/calendar/booking-service.ts`); Booking only `uses` Calendar. Without it Booking offers no slots and a booking POST answers 503. Booking's mail goes through the core provider.
- DAV follows the apps: the calendars area needs Calendar on, the address-book area needs Contacts on.

**Protocol code moved into the apps (session 3, later).**
- JMAP: all of `src/lib/jmap` is now `packages/plugin-app-email/src/jmap`; `/jmap/*` and `/.well-known/jmap` are Email routes (`routes/jmap`, `routes/well-known/jmap`, gated; thin entries in `src/app`). Core keeps only `src/lib/email/jmap-shared.ts` (upload prefix, session URL used by Settings).
- CalDAV / CardDAV: the system keeps the protocol (paths, auth, PROPFIND, sync tokens, change log, `handler/collections/reports/common/changes`). Calendar answers for `calendars` and Contacts for `addressbooks` through a `DavAreaAdapter` (`src/lib/dav/area.ts`) registered as `dav.areas`; `calendar-*` files live in `plugin-app-calendar/src/dav`, `card-*`/`contact-*` in `plugin-app-contacts/src/dav`. An area whose app is off or not built answers 404.

**Tools belong to the apps (session 3, last).** New register `tools` (`ToolEntry` in the SDK): one definition (name, description, zod input, optional `mcp` block with scope, mailbox, hints, untrusted) serves the chat Assistant and MCP. `src/lib/tools/registry.ts` lists the tools of plugins that are built and on, per request (`activeTools`, `assistantPluginTools`, `registerPluginMcpTools`); `server.ts` and `chat.ts` only add what is the system's own (admin tools, docs, plugin management, chat files, external MCP servers). Email offers the mail tools, send review, notes, labels, scheduled sends, templates, attachments, folders, follow-ups, open email and the email table (`plugin-app-email/src/tools`); Calendar its eight (hidden for an account with Calendar off); Contacts `search_contacts` (Assistant only). The mail logic itself (`runEmailTool`, drafts, send review, change tools) stays in `src/lib/agent` because the approval screens and the auto-reply agent share it. A tool can throw `ToolFailure` to answer an MCP error with extra fields. Drive and Booking have no tools yet.

**Still not done:** shared services and components stay in core, so a build without an app still holds its `src/lib` code (only handlers, screens and layouts drop out). The database-table question is answered in [App tables](#app-tables-session-4). Importers and domain records registers are planned. Other account-creation paths (`accounts/create.ts`, MCP admin tools) do not use `account.setup`. Calls is built but parked by the owner. UI strings are English only.

Verification (2026-12-10): `npx tsc --noEmit` clean; `npm run build` passes (`dist/server/index.js` 751 KB full, 754 KB with only Email); dev server: Inbox, Contacts, Calendar, Drive and Booking screens and their APIs work after sign-in (local demo account), public `/d`, `/book`, `/c` pages render; `db:smoke` PGlite 81/81; new tests pass (`plugin-list`, `system-sender`, `app-gate`, `system-overview`, `calls`, `app-routes`, `account-setup`, `database-dialects`). Full suite: 2627 tests, 8 fail, all outside this work (backup-streaming query count, i18n catalog parity, message-split-hover-actions, message-undo-toast CSS, node-fetch-adapter x3 socket errors, planner-statistics); not compared against a clean checkout. Lint: new files add no errors; existing errors remain in untouched files.
Not verified: browser run of `/system`, `/system/app-calls`, the calendar toggle and the apps menu, sending and receiving mail through the moved routes, creating events/contacts/uploads by hand; `build:node`, `build:vercel`; MySQL `db:smoke`; a real Jitsi room; list sync against GitHub; Workers Free size limit of the `full` build.

## App tables (session 4)

Built (`fa31a591`). Each app owns its tables, its migrations and its clean-up.

**Decisions (owner):** every app has its own migrations; they run when the app is installed or switched on; when an app goes the admin either removes its data ("Remove data", before removing the app) or leaves it so a reinstall finds it; the mail store belongs to Email; with Email off, mail handling is out of scope (`SYSTEM_EMAIL_FROM` is the only system sender).

**How (baseline approach, no surgery on the 113 core migrations):**
- `mailflare.tables` in each app's package.json. Claims: Calendar 5, Contacts 2 (`dav_cards`, `contact_details`; `contacts` stays core), Booking 2, Drive 3, Calls 1, Email 23. Shared DAV tables (`dav_collections`, `dav_changes`, `dav_sync_state`) stay core. The resolver refuses double claims, unknown tables and non-apps.
- `packages/plugin-app-*/migrations/{sqlite,pg,mysql}/0000_baseline.sql`: final DDL (tables, indexes, triggers, PostgreSQL trigger functions, seed rows). Written by `scripts/generate-app-baselines.mjs` (SQLite from a fresh database after core; PostgreSQL and MySQL from the statements of the core history that act on owned tables, data fixes left out); `--check` is run by `tests/plugin-migrations.test.mjs`. Later changes are hand-written numbered files (all three dialects, same names).
- The resolver bundles them into `src/plugins/generated-migrations.json` (gitignored, apps in dependency order) and adds `tables`, `functions`, `cleanupBlocked` to `catalog.json`.
- `applyPluginMigrations` (`src/lib/plugins/migrations.ts`): ledger `plugin_migrations`; an app that is off waits; a baseline whose tables all exist is only recorded, none exist runs, some exist repairs (already-exists errors tolerated). `changePlugin` runs an app's pending migrations on enable and install (an enable that fails is rolled back to off).
- "Remove data": `describePluginData` / `cleanupPluginData` (`src/lib/plugins/data.ts`, helpers in `data-utils.ts`), `GET/POST /api/admin/plugins/data`, a button with a type-the-name confirm on Admin → Plugins. Refused while the app is on, while something that needs it is on, and for Email. Drops tables in several passes (children first), PostgreSQL trigger functions, the app's ledger and `plugin_records`, audits it, and first runs the app's `data.cleanup` register (Drive removes stored files). Removing an app that has data: blocked until removed, or "Remove, keep data" (`keepData`).
- Tolerant of missing app tables: time-zone route, inbound invitation registration, Drive shared-object check, `usage.ts`, backups (only for an app that is switched off: export writes its missing table as empty, restore skips it and logs; for an app that is on, a missing table still means migrations are pending, as before).

**Limits, plainly:**
- Core history still creates the app tables. On every install, new or old, a baseline is only recorded. The baseline really runs only after "Remove data". A later squash of core history can stop core creating them.
- Email: claim and baseline only. "Remove data" is refused. 388 core files (`src`, `server`, `scripts`) still name a mail-store table or its schema export (list in the shared notes folder, `core-files-reading-email-tables.txt`, matched by name so some are type-only). Main areas: `src/app/api/*`, `components/messages`, `components/settings`, `lib/email`, `lib/import`, `lib/promotions`, `lib/messages`, `lib/agent`, `lib/domains`, `lib/deliverability`, `lib/spam`, `lib/mailboxes`, `lib/labels`, `lib/backups`, `lib/profile`, auth and account code, `worker.ts` and `server/`. Making those tolerate missing tables is the work still to do before Email can be cleaned.
- Not removed by Remove data: DAV change-log and collection rows in core tables (`dav_changes`, `dav_collections`) that belonged to Calendar or Contacts; foreign keys from core tables to an owned table (none exist for the four removable apps; PostgreSQL drops without CASCADE so a new one would refuse loudly).
- Drive's stored-file removal runs in one request; a very large Drive may need repeated tries (it is safe to repeat).
- MySQL baselines are generated from the MySQL history and checked for statement placement only; not run against a MySQL server.
- `/api/v1/plugins` and the MCP admin tool do not take `keepData` and there is no API for Remove data (admin screen only).

**Checks (2026-12-10):** `tests/plugin-migrations.test.mjs` (10 tests: ownership, baselines up to date, record-only, off apps wait, refusals, drop and reinstall, later file, repair, PostgreSQL schema equality for all six apps on PGlite); `db:smoke` SQLite and PGlite (97 checks each, includes drop and reinstall of four apps).

## Stage A (session 5)

Built on `plugin-impl`, not pushed or merged (details of the design are in CLAUDE.md and `docs/apps-and-plugins.md`):

- **Landing app:** `landingPath` rule (`src/lib/apps/landing-utils.ts`), `/welcome` system page, `AuthGuard`, `/`, setup pages, logout and account switch go through it, PWA `start_url` is `/`.
- **Email off:** signup makes no mailbox; the Worker `email` handler and `intakeIncomingMail` reject once, `intakeProviderMail` and the queue consumer drop, mail polling stops (`isEmailAppOn`, `src/lib/apps/mail-app.ts`); no sender guess without Email, System page shows `SYSTEM_EMAIL_FROM` as missing; domain card shows only the domain; Calendar invitations (`sendToAttendees(env, ...)`), Booking confirmation and host notice send nothing; calendar guest field hidden. Mail tools, assistant and MCP tools and JMAP were already gated by the app's own registers and `appGate`.
- **Booking without Calendar:** new table `bookings` (schema, `migrations/{sqlite,pg,mysql}/0001_bookings.sql`, `mailflare.tables`, backup lists and group), `claimReservation` conditional insert, `/api/booking/bookings` (list, cancel), bookings list on the Booking page, host notice email, `cancelBookedEvents` on `calendar.v1`. The old Calendar-only path is kept for a database whose migration has not run. Calendar refusing after a claim gives the claim back.
- **Remove data** clears `dav_changes`, `dav_sync_state` and `dav_collections` rows of Calendar (`cal:`) and Contacts (`card:`) (`src/lib/plugins/shared-sync.ts`).
- **Migration tooling changes needed for a table added after the baseline:** the baseline generator and the backup coverage tests read tables created by an app's numbered files; the baseline only counts the tables it creates (`createdTables`).
- Docs: `docs/apps-and-plugins.md` (new), `docs/usage/booking.md`, `CLAUDE.md`, this log. `scripts/.tmp-own.mjs` deleted.

Checks and results are in [Stage A checks](#stage-a-checks).

## Stage B (session 5)

What was built:
- **Header.** A backup document (still format version 2, so a previous Mailflare restores it and ignores the new keys) carries `header` (Mailflare version, every plugin's id, version, on/off state, newest applied migration) and `files` (per app, the object-storage keys its rows refer to, from `mailflare.files` in the manifest: Email `messages.raw_r2_key` and `message_attachments.r2_key`, Drive `drive_items.r2_key`; at most 20 000 keys per app, then `truncated`).
- **Tables from manifests.** `src/lib/backups/tables.ts`: `listBackupTables()` is the system tables (the order list minus anything an app claims) plus each app's `mailflare.tables` from `catalog.json`. `DatabaseBackupTable` is now a string. `LATER_MIGRATION_TABLES` is the core-later list plus every app table. Derived app tables (`jmap_*`, `message_action_undo_claims`) stay out. Table groups take an app's tables by app (`APP_GROUP`). The coverage check is unchanged.
- **Preview.** `preview.ts` (pure: `buildRestorePreview`, `unresolvedConflicts`, `skippedApps`) and `restore-service.ts` (`previewUploadedBackup`, `restoreWithChoices`, `describeInstallation`). Conflicts: app unavailable (off, not installed, no tables, half-present), newer, older, files missing. A conflict has options with the recommended first; `cancel` and `fix-first` never go ahead. The token is a hash of the installation and the backup; a mismatch refuses.
- **Skip is only offered when an app has no data tables here.** Restoring deletes accounts first and their rows cascade, so skipping an app whose tables exist would lose them silently. Such an app offers "restore its data too". A half-present app (pending migration) offers fix first or cancel.
- **States.** `keepStates`: this installation's `plugin_states` stay unless the admin ticks a plugin. Legacy callers (`restoreDatabaseRecords`, recovery) restore exactly as before.
- **One app.** `onlyTables`: only that app's tables are emptied and refilled, accounts untouched. Failure after the teardown leaves the usual `backup_restore_state` and recovery path.
- **App downloads.** `GET /api/admin/plugins/data/export?id=` gives a backup document with `scope.app`; it restores only as that app's section (a whole-database restore of it is refused).
- **Screens.** `src/components/conflicts/conflict-screen.tsx` (shared), `src/components/backups/restore-dialog.tsx` (Admin → Backups), Admin → Plugins asks on remove (download first, keep data, remove data too, cancel) and on install over leftover data (use it, download and start empty, cancel).
- **API and MCP.** New admin scope `backups`: `GET /api/v1/backups`, `POST /api/v1/backups/restore` (`preview: true` or `choices`), MCP `manage_backups`. Session route `POST /api/backups/restore/preview`; `POST /api/backups/restore` takes `choices` and answers 409 with the preview when a conflict is open. No defaults for conflicts.
- After a restore from an older version (or one with unknown versions) the plugin migrations run (`applyPluginMigrations`).

Limits: the preview checks at most 200 stored files per app; one-app restore needs the app's rows to point at accounts that exist (otherwise it fails after the teardown and the recovery copy is named).

Checks run are in [Stage B checks](#stage-b-checks).

## Stage C (session 5)

Built:
- **Audit (work item 1).** `scripts/audit-app-imports.mjs` lists, per app, the core modules it imports grouped by SDK service; the full report is [APP-SDK-AUDIT.md](APP-SDK-AUDIT.md). Core modules still imported: Booking 46, Contacts 61, Drive 66, Calendar 89, Email 154, Calls 0. This is the work list for moving each app.
- **SDK version.** Apps state `mailflare.sdk` (`^1.0.0` for the five apps); `validateSdkRanges` fails the build when a plugin's range does not fit `packages/plugin-sdk`'s version.
- **Import rule (3).** `importViolation`: no app imports another app (all apps, now); an app marked `isolated` may not import `@/…`. Calls is `isolated` and passes. The other five are not marked, because they still import core (see audit); mark each when its row is empty. Checked end to end: a temporary isolated test app importing `@/lib/ids` failed the resolver with the reason.
- **Own repositories and pins (5).** `mailflare.config.json` `pinned` map (repo + exact version), `scripts/fetch-plugins.mjs`, `external/<id>` workspace (gitignored), resolver reads `packages/` and `external/`, checks the pin at the exact version and refuses an id that is in both. Tested against local git repositories (add, keep, upgrade, downgrade, remove, wrong id/version).
- **Self-update keeps the list (6).** `.github/workflows/deploy-update.yml` restores `mailflare.config.json` after replacing the tree. `tests/deploy-update-keeps-plugin-list.test.mjs` runs the real step against local repositories: list kept, a second update makes no commit (no extra build), an installation without a list is unchanged. The test fails without the change. (Override of the earlier "workflow must not change" decision, approved by the owner on 2026-12-11.)
- **Releases (7).** `releases-utils.ts` / `releases.ts`: reads GitHub releases daily (`Plugin release check` job) and on **Check for updates**; `assessRelease` (fits, problems naming both sides, options); Admin → System shows each plugin's releases with Upgrade or Go back and the shared conflict screen; `POST /api/admin/system/releases` pins the release in the list file only when the chosen option goes ahead; the downgrade warning for a migration the older release does not know; the rollback warning and `installNewPlugins` not re-running the install step on an older build. `nextListFile` keeps `plugins`.
- **Update check reads releases, not branches (owner, 2026-12-11).** `fetchUpstream` (`src/lib/system/upstream.ts`) used raw `package.json` files on `main`. It now reads each repository's latest published release (`/releases/latest`): the system and in-repo packages at `hieunc229/mailflare`'s tag (the package manifests at that tag), a plugin with its own `repository` at its own latest release (refused when the manifest version differs from the tag). No release means no update offered; the system line uses `isNewer`, so an older release never shows as an update.
- Docs: `docs/releasing-a-plugin.md`, `CLAUDE.md`.
- Fix found on the way: `table-groups.ts` (a client component imports it) pulled the server database code into the browser bundle through `owned-tables.ts`, which broke `build:node`; the pure part is now `owned-tables-utils.ts`.

Added after the owner asked to go all the way:
- **SDK host surface.** `packages/plugin-sdk/host-surface.json` lists the core modules apps may use (289); `scripts/generate-sdk-host.mjs` writes a one-line facade for each in `packages/plugin-sdk/src/host/` (`@mailflare/plugin-sdk/host/<path>`). Every app file that imported `@/…` now imports a facade. Every app is `isolated`; the audit shows 0 direct core imports for all six, and `tests/sdk-host-surface.test.mjs` keeps it so.
- **Code only one app uses now lives in that app.** `scripts/move-app-modules.py` moved the 151 core modules (Email 120, Calendar 13, Booking 8, Drive 8, Contacts 2) that exactly one app imports (transitively) to `packages/plugin-app-<id>/src/system/<path under src>` and rewrote their imports (relative inside the app, host facade for what stays in core). Tests, scripts, lint levels and docs follow the new paths; `tests/helpers/host-alias.mjs` lets bundling tests resolve facade imports. What remains in `src/lib` is used by core as well (the inbound pipeline, auth, sending, search, DAV, backups and the like), so it is core by definition; an app reaches it only through the facade list.
- **Each app removable at build (4).** `scripts/check-without-each-app.mjs --build` builds without each app (and what requires it): all six pass (resolver, type check, Worker build).
- **Email's data removable (8).** `dataRemoval: "empty"`: "Remove data" deletes every row and the stored files and keeps the empty tables, because core, Calendar and the agent/import/routing/audit tables hold foreign keys into them (dropping fails on SQLite and would break writes of those tables). Checked on a running self-hosted server with SQLite: remove tracking and Email, then all five apps' data, probe every GET route (no 5xx; only Email's routes answer 404), make a backup and preview its restore, run every scheduled job (`scripts/run-scheduled-jobs.ts`, all pass), switch Email on again (routes answer as before). `scripts/db-smoke.ts` covers the removal with core rows pointing at it on SQLite and PGlite.

Not done / not checked:
- MySQL: not run (Docker is installed but its daemon needs a macOS prompt only the owner can answer); the MySQL branch of `emptyOwnedTables` (`DELETE … LIMIT`) is untested.
- No plugin lives in its own repository yet (none has `repository`), so Admin → System lists no releases; upgrade and downgrade were tested with pure functions and a mocked GitHub only.
- Removing Email's data on Cloudflare D1 (workerd) was not run; the statements are chunked for its limits.

Checks run are in [Stage C checks](#stage-c-checks).

## Open questions

Kept in one place: [APP-PLUGINS.md, Open questions](APP-PLUGINS.md#open-questions). Also, before merging: try send, receive and bounce events once with a real Resend and AWS account (listed in [Plan to finish](APP-PLUGINS.md#plan-to-finish)).

## Key files

| Area | Files |
| --- | --- |
| SDK | `packages/plugin-sdk/` |
| Host | `src/lib/plugins/` (`host`, `context`, `routes`, `migrations`, `admin`, `usage`, `sync`, `github-list`, `list-utils`), `src/plugins/` |
| Resolver | `scripts/resolve-plugins.mjs`, `scripts/resolve-plugins-utils.mjs` |
| Management | `src/app/(admin)/plugins/`, `/api/admin/plugins`, `/api/v1/plugins`, `src/lib/agent/plugin-tools.ts`, `src/lib/mcp/admin-tools.ts` |
| Tracking | `packages/plugin-tracking/`, `src/app/api/i/[file]/route.ts`, `src/lib/plugins/send-options.ts` |
| Database connectors | `packages/plugin-db-*/`, `src/db/drivers/load.ts` |
| Mail connectors | `packages/plugin-email-resend/`, `packages/plugin-email-ses/`, `packages/plugin-sdk/src/{mail.ts,mail-types.d.ts,aws.ts}`, `src/lib/mail-connectors/` |
| Tests | `tests/plugin-list.test.mjs`, `tests/plugin-tracking.test.mjs`, `tests/mail-connectors-missing.test.mjs` |

## Stage A checks

Run on `plugin-impl`, session 5.

Passed
- `npx tsc --noEmit`: clean (also for 8 plugin-list variants).
- `node --test tests/*.test.mjs`: 2651 pass, 5 fail. The 5 are the known baseline failures (backup-streaming query count, i18n catalog parity, message-split-hover-actions, planner statistics, "stack anchors at bottom left"). Matched by name; not re-run on a clean `main`.
- `node scripts/generate-app-baselines.mjs --check`: passes.
- `npm run db:smoke`: SQLite 103/103, PGlite 103/103.
- `npm run lint`: no new errors (9 old errors in untouched files).
- Builds: `build`, `build:node`, `build:vercel`; full, and without each of Email, Calendar, Booking, Drive, Contacts, Calls, and Email only. Left-out app code is absent from the output. Workers upload gzip 2813.76 KiB (limit 3 MiB).
- Live on the Node server: login, apps list, booking claim/double-booking refusal/simultaneous posts (one wins), cancel frees the time, booking with Calendar off, Email off (`/` lands on the first app, `/jmap/session` and `/api/messages` answer 404).

Not checked
- MySQL `db:smoke` (no MySQL or Docker available).
- Screens by hand in a browser (Admin → Plugins remove/reinstall, apps menu, Email send/receive/reply/forward, Calendar invite/RSVP/reminder, Drive, CalDAV/CardDAV/JMAP clients).
- Existing-install test on Workers, Node and Vercel with a copy of real `main` data, rollback, and `main` ↔ branch backup restore.
- Resend and Amazon SES (need the owner's real accounts).

## Stage B checks

Passed
- `npx tsc --noEmit` clean; `npm run lint` adds no errors.
- `tests/backup-restore-apps.test.mjs` (12 tests, SQLite): header and file keys written; every conflict in the table gives its options; open conflicts refuse and change nothing; stale token refuses; plugin states kept or taken by choice; one app restores alone; an app's own download restores only that app; a backup without a header restores ("versions unknown"); a skipped app; missing files listed.
- `npm run db:smoke`: SQLite and PGlite 105/105, including restoring one app's section.
- `node --test tests/*.test.mjs`: the only failures are the known baseline ones (and the flaky node-fetch group, identical with and without these changes).

Not checked
- MySQL `db:smoke`.
- The preview and plugin screens by hand in a browser, each option once; remove an app with "download first" and restore that download.
- Restoring a real backup made on `main`.

## Stage C checks

Passed
- `npx tsc --noEmit` clean; `npm run lint` adds no errors (the same 8 old ones).
- New tests: `tests/plugin-isolation-and-pins.test.mjs` (6), `tests/plugin-releases.test.mjs` (7), `tests/deploy-update-keeps-plugin-list.test.mjs` (3; fails without the workflow change). `tests/plugin-list.test.mjs` updated for the `plugins` key.
- `node --test tests/*.test.mjs`: failures are only the known baseline ones.
- Builds: `npm run build`, `build:node`, `build:vercel` pass; the Workers upload is 2835 KiB gzipped (limit 3072).
- `db:smoke` SQLite and PGlite 105/105 (run after Stage B; Stage C changed no schema).

Not checked
- Everything listed under "Not built" above.
- Admin → System release screens by hand in a browser.
- The existing-install test, repeated for Stage C.


## Release checks

Run on `plugin-impl` on 2026-12-11, before the 0.6.0 release. `main` at `027a5c8d` is merged in.

### Changes made during the checks

- **Docker build fixed** (`Dockerfile`, `.dockerignore`): the `deps` stage installs `git`, copies `mailflare.config.json` (optional) and the three fetch scripts, runs `node scripts/fetch-plugins.mjs` **before** the install, then `npm ci` (or `npm install` when `external/` holds a download, because the lock file may not list it). The runtime stage copies `external/`. `.dockerignore` skips the host's `external/`, so the image always follows the pins. Build arg `MAILFLARE_PLUGIN_REPOSITORY_BASE` points at a mirror. An empty value is now treated as unset (`fetch-plugins-utils.mjs`). No list file or no pins: nothing is downloaded, `external/` is an empty folder. Docs: `docs/releasing-a-plugin.md#docker`, `docs/deploy-docker.md`.
- **Test fixes** (all branch-only breakage from the Calls work and the app list, none exists on `main`): `tests/calls-cloudflare.test.mjs` had a leftover duplicate block (syntax error, so the whole file failed to load) and a stale count (two rooms, expected one meeting); `tests/app-gate.test.mjs` expected `app-calls` last in a sorted list; 146 new English keys were missing from all 33 catalogs in `public/locales` (`tests/i18n.test.mjs`), now added as English text, which is how untranslated keys are already stored.
- Changelog `changelog/0.6.0.md` and its row in `changelog/README.md`.

### Passed

- `npx tsc --noEmit`: clean. (Stale generated types in the ignored `.next/dev/types` still named the old `video-calls` routes and failed the per-app builds until deleted; that folder is rebuilt by every build.)
- `node --test tests/*.test.mjs`: 2892 tests, 2890 pass, 0 fail. The five failures recorded in Stage A did not fail this time; they are the flaky ones. Nothing is left to compare with `main`.
- `node scripts/generate-app-baselines.mjs --check`: passes.
- `npm run db:smoke`: SQLite 113/113, PGlite 113/113.
- `npm run build`, `build:node`, `build:vercel`: pass. `node scripts/check-without-each-app.mjs --build`: all six apps pass.
- **By hand in a browser (Node build, SQLite, seed account):** Admin → Plugins: switch an app off and on (Calendar, Drive, Email, Booking); "Remove data" (Drive tables dropped, switching on again recreates them); "Remove" keeps data (Drive tables stay, "Needs redeploy", then "Install"); "Remove" on an app with rows shows the four options, "Download its data, then remove" downloaded the file and dropped Calendar's tables, reinstalling and restoring that download brought back both events. Restore preview: Everything, Booking only and Email only each shown; Email-only restore ran ("safety copy saved"). Email off: `/` opens Calendar, `/api/messages` and `/jmap/session` answer 404, the apps menu lists Calendar, Bookings, Contacts; Email and Read receipts back on afterwards. Booking with Calendar off: booking page, public page, available times and a real booking all work. Admin → System: opens, "Check for updates" runs, every app shows OK.
- **Existing install (Node, SQLite):** built `main` and the branch, seeded on `main`, added a calendar event pair, two contacts, a Drive folder and file, a booking link and a booking, took a backup. The branch started on the same data: it applied 8 migrations (`0120_add_plugins`, `0121_add_meeting_links` and each app's baseline), every list and the file content were identical, the booking slot stayed taken, all five apps were on. Data added on the branch (event, contact, folder, booking) was visible again when `main` started on the same data. The `main` backup restored on the branch (preview shows "versions unknown", no conflicts) and the data went back to the `main` state.

### Failed or not as hoped

- **Lint**: `npm run lint` reports errors. `main` has 7 (the React hook rules and a test using `module`); the branch has the same 7 at their new paths, plus `EnvProviderStatus.tsx` (the same hook-rule class, moved out of the domains page) and 11 in `packages/plugin-calls-cloudflare` (design-system rules for raw buttons and palette colours, and set-state-in-effect rules) from the Calls work.
- **A backup made on the branch is refused by `main`** with "The selected file is not a valid Mailflare backup". The cause is that the backup lists tables `main` does not have (`bookings`, `meeting_links`, `plugin_records`, `plugin_states`). Refusing is safe, but the message does not say why. `main` has no preview screen, so it cannot show the reason either.
- **Bookings with Calendar off** shows "Could not load upcoming events." in the left column (it asks the Calendar route, which is gone). Bookings still work.
- **Remove is greyed while data is in use** (Booking links, Contacts, Email); the buttons offered are "Remove data" and the switch. The "download first" choice appears only through "Remove" on an app with rows that is not "in use" (Calendar worked).
- On the self-hosted server, Remove and Install show "Needs redeploy" (the list file cannot be written there); the data side works.

### Not done, needs the owner

- `docker build` with a pinned plugin (and without pins): the Docker daemon was not running and I was not allowed to start Docker Desktop. To prove it: make a local plugin repository (see `tests/plugin-isolation-and-pins.test.mjs`), serve it over HTTP (for example `git update-server-info` and `python3 -m http.server`), add the pin to `mailflare.config.json`, then `docker build --build-arg MAILFLARE_PLUGIN_REPOSITORY_BASE=http://host.docker.internal:<port> .`.
- MySQL `db:smoke`: no MySQL server, and no Docker.
- Existing-install test on Cloudflare Workers (D1) and on Vercel; `wrangler deploy` and `vercel` runs.
- Resend and Amazon SES with real accounts (skipped on the owner's say-so).
- Releases from a real GitHub repository: no plugin has its own `repository` yet, so Admin → System lists no plugin releases, and the update line has not been checked against the real `v0.6.0` release.
- After the merge to `main`: publish the `v0.6.0` GitHub release, because the update check and the Docker image now go by releases.
