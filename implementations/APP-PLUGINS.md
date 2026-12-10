# Mailflare apps as plugins

Proposal for the `plugin-impl` branch, based on the working tree including the mail and platform connector changes. The five existing app-menu entries become first-party app plugins. An installation with all five should feel like today's Mailflare. Video Calls would be a sixth app and the first new provider of a service another app can request.

## Existing installations must not break

This rule overrides everything else in this plan. If a step cannot meet it, the step waits.

**Every step ships on its own.** Merging to `main` deploys, so each merge leaves existing installations working with no visible change for users. Keep the current code path until the new one is verified, then remove the old one in a later step (the same rule PLUGINS.md uses for connectors).

**Updates and builds**

- All five current apps are `legacy: true`, so the first update includes them on installations that still build without a list file the old way.
- **Apps are never removed automatically.** `legacy` only protects the first update; after that the usage check decides, and it could drop an unused app (Drive leaving the menu). So the usage check never drops an app that an existing installation already has. Only an admin removes an app, after the blockers in [Upgrades](#upgrades-rollback-and-release-criteria). Features and connectors keep today's usage rule.
- **In the build is not the same as turned on.** New apps (Video Calls) may be in a build, for example through the `full` preset that Docker uses, but arrive **off**. An admin turns them on. A manifest states this with a default state (`defaultEnabled: false`); the five current apps default to on, as they are today. Providers have no switch: they stay idle until selected (see [Plugin kinds](#plugin-kinds)).
- **Being in a build never runs anything.** A plugin's install step, migrations and jobs run only once it is turned on (or, for a provider, selected). An item that is built but off or idle changes no data.
- **The database is the source of truth for admin choices.** `plugin_states` already stores each install, remove and on/off choice with who made it and when. `mailflare.plugins.json` is only a copy that tells the build what to include; the five-minute sync rewrites it from the database. [Plugin sync](../src/lib/plugins/sync.ts)
- **A missing list file builds `full`, not `legacy`.** The self-update drops the file, so the next build has no list until the sync writes it back. Building `legacy` there would hide a non-legacy app the admin installed and bring back a legacy app the admin removed, for a few minutes. Building `full` includes everything, and the runtime availability check reads `plugin_states`, so users see exactly the admin's choices: removed or switched-off items stay hidden, new items stay off. The sync then writes the list and the next build drops the extras. Installations without `GITHUB_UPDATE_TOKEN` never get a list file, so they keep building `full` (today they keep `legacy`); the runtime check still shows only what is on. **Override past decision** (approved by the owner, 2026-12-10): PLUGINS-IMPL.md "Self-update and the list file" says that build uses `legacy`.
- **Activation defaults are settled before step 1a**: which items are `legacy`, which default to on, and which presets include them.
- Old manifests keep working: `requires` as a list of ids, `mailflare: ">=0.1.0"`. A missing version range counts as compatible.

**Data**

- No renamed tables, columns, object keys, environment variables or `app_settings` fields. Old variables keep working.
- Migrations only add, in SQLite/D1, PostgreSQL and MySQL. New code works **before** the admin applies a migration, because the deploy comes first and migration later (use `isMissingTableError` / `isMissingColumnError` as today).
- Rollback: the previous version still runs on data the new version wrote. Nothing writes a value old code cannot read.
- Backups made before the change still restore, and backups made after still restore on the previous version.

**Outside contracts stay the same**

- Public links and endpoints: `/book/…`, `/c/…`, `/d/…`, `/api/i/…`, `/api/inbound/*`, `/api/provider-events/*`, JMAP, CalDAV/CardDAV, `/api/v1/*`, MCP tool names, outgoing webhooks.
- API response shapes and API key scopes. Device sign-in and push registration for the mobile apps; older app versions keep working.
- The Worker name targeted by Cloudflare Email Routing rules (`CF_EMAIL_WORKER_NAME`).
- Existing UI slot names and the props they pass, so `tracking` keeps working unchanged.
- Translation keys already in the catalogs.

**Work in progress during a deploy**

- Queue messages, import jobs, outbound jobs, webhook retries and follow-ups created by the old version are processed by the new one. Queue message shapes only gain optional fields.
- Browser tabs running the old JavaScript and the installed web app's cached copy keep working against the new server until they reload.

**New settings never block**

- A missing new setting (for example `SYSTEM_EMAIL_FROM`) only shows a warning on the check page; the old behavior continues.
- The check page and version checks report problems; they never stop a running installation. Only the build fails on an unmet hard version range, before anything is deployed.

**Existing-install test for every step**

Before a step is merged: take a copy of current `main` with real data, update it to the step on Workers, self-hosted Node and Vercel, confirm users see no change (sign-in, inbox, sending, receiving, calendar, Drive, contacts, booking links, DAV and JMAP sync, mobile app), then roll back and confirm again.

## Three layers

Everything depends only on the layer below it.

| Layer | What it is | Depends on |
| --- | --- | --- |
| System | Always present, not an app | Nothing above it. It needs exactly one database and one storage, supplied by connectors that plug into it |
| Apps | Email, Calendar, Booking, Drive, Contacts, Video Calls | The system, and optionally other apps |
| Plugins | Connectors and features that extend an app or the system | The app or the system they extend |

Rules:

- **A plugin may require an app. An app never requires a plugin.** An app works, in a reduced form, when none of its plugins are present. For example, Email without any mail connector opens normally, cannot send or receive, and tells the admin to set up a mail provider.
- **The system never depends on an app.** Sign-in, domains and the password reset flow work without any app installed. Sending the reset **email** needs a mail sender, which only exists when Email and one of its `email-*` connectors are installed; without one, an admin resets the password by hand. See [System mail](#system-mail).
- **Apps may depend on other apps**, either hard (`requires`) or soft (`uses`, "works better with"). See [How apps talk to each other](#how-apps-talk-to-each-other).
- Database and storage connectors serve the system. Apps reach the database and storage through the system and never name a connector. Email and Drive both store files this way and share blobs as they do today. [Shared object deletion](../src/lib/drive/shared-objects.ts)

### What the system owns

- Accounts, sign-in, sessions, MFA, password reset, devices and API keys.
- Domains: adding a domain, its zone and DNS management on Cloudflare (or a manual zone). [Domain provisioning](../src/lib/domains/provision.ts)
- Licensing, admin, the plugin host, Admin → Plugins.
- Shared services: database, storage, queues, scheduled jobs, realtime, backups.
- The workspace shell: navigation, account switching, layout primitives.

### What each app owns

| Plugin | Owns | Integration to preserve |
| --- | --- | --- |
| `app-email` | Mailboxes, aliases, sending and receiving, outbound jobs, routing rules, spam, suppression, DMARC and TLS-RPT reports, MTA-STS, inbox and folder routes, reader, composer, drafts, search, mail settings, JMAP | Shared mailboxes, private drafts, send API, mobile, inbound delivery, tracking |
| `app-calendar` | Calendar, event editor, invitations and responses, feeds, imports, reminders, CalDAV calendar operations | Invitation delivery and RSVP from the reader, recurring events, assistant and MCP tools, optional meeting links |
| `app-booking` | Booking editor, public booking pages, availability, confirmation templates | Public guests keep exactly their current booking authority |
| `app-drive` | Drive, uploads, folders, sharing, previews, trash, imports, public file links | Email attachments visible in Drive, save from the reader, existing object keys, permissions, resumable uploads |
| `app-contacts` | Address book, recipient lookup, contact imports, CardDAV address-book operations | Mailbox-scoped suggestions, learned contacts and display names. Mail filtering still honors saved blocks and sender relationships when Contacts is absent |
| `app-video-calls` (new) | Meeting rooms, the `meetings` service, video provider settings and credentials | Video providers are `provider` plugins that require it |

Conversation notes travel with Email. A user still opens Booking from Calendar or the app menu. [Current app menu](../src/components/apps-menu.tsx) · [Contacts behavior](../docs/usage/contacts.md) · [Booking behavior](../docs/usage/booking.md)

### Dependencies

| Plugin or app | Requires (hard) | Uses if present (soft) |
| --- | --- | --- |
| `email-cloudflare`, `email-resend`, `email-ses`, `email-smtp`, `email-imap` | `app-email` | |
| `tracking` | `app-email` | |
| `db-*`, `storage-*` | (serve the system) | |
| `app-email` | | `app-contacts` (recipient lookup), `app-drive` (save attachments) |
| `app-calendar` | | `app-email` (send invitations, RSVP), `app-video-calls` (meeting links) |
| `app-booking` | `app-calendar`, `app-email` (confirmations) | |
| `app-drive`, `app-contacts`, `app-video-calls` | | |

Without Email, Calendar keeps events and hides invitations. The existing admin guard against removing the last sending connector stays, as a guard on Admin → Plugins, not as a dependency of Email.

### Package names

Follow the existing `plugin-<type>-<service>` pattern: `packages/plugin-app-email`, `plugin-app-calendar`, `plugin-app-booking`, `plugin-app-drive`, `plugin-app-contacts`, `plugin-app-video-calls`. The plugin id drops `plugin-` (`app-email`).

### Plugin kinds

Every package states its `kind`. The kind decides which layer it extends and how the build and Admin treat it. `feature`, `provider` and `database` exist today; `app` is new.

| Kind | Examples | Extends | On/off switch | Removal blocked while |
| --- | --- | --- | --- | --- |
| `app` | `app-email`, `app-calendar`, `app-drive` | The system | Yes (Email: see open question 3). New apps start off | Never removed automatically. An admin's removal is blocked while it serves public links, has dependents, has unfinished jobs, or holds data someone is entitled to use |
| `feature` | `tracking` | An app | Yes | Its usage detector reports use |
| `provider` | `email-*` (Email), `storage-r2`, `db-d1` (system), later video providers (Video Calls) | An app or the system | No. Turned on by being **selected** in the owner's settings | A domain, variable or saved credential still uses it |
| `database` | `db-postgres`, `db-mysql`, `db-libsql` | The system | No | It is the active driver |

- The package name's type matches what it extends: `app-*` for apps, `email-*` for Email providers, `db-*` and `storage-*` for system providers. A feature has no type (`tracking`).
- Each kind has its own explicit rules in the resolver and the admin host. Today the admin host treats every non-feature as a connector; that must change before `app` exists (step 1a).
- The check page groups items by kind.
- **Providers are turned on by selection, not by a switch.** A provider's own manifest says which app or system service it serves. It does nothing until an admin selects it there and gives it credentials, as mail providers work today (Domains → sending provider). A video provider is in the build, idle, until an admin picks it in Video Calls settings. `defaultEnabled` applies to apps and features only.

### Required

Some things must always be present. The resolver fails the build when one is missing, Admin → Plugins refuses to switch off or remove one and names the reason, and the check page lists them.

**Plugins and apps**

| What | Rule | Today |
| --- | --- | --- |
| Database | Exactly one: the connector the active database needs (`db-d1`, or one external driver) | Forced by the build (`requiredPlugins` in [resolve-plugins.mjs](../scripts/resolve-plugins.mjs)) |
| Storage | Exactly one. On Workers `storage-r2` unless B2 or S3 is configured; self-hosted and Vercel use their built-in buckets or B2/S3 | Not forced; a Worker build without it fails only at runtime. Force it like the database, with a build variable naming B2/S3 when the secrets are not visible at build time |
| At least one app | The last app that is on cannot be switched off or removed | New |
| A landing app per account | Every account can open at least one app, or gets a system landing page | New rule (see [Migration sequence](#migration-sequence)) |
| Email | On throughout the move (open question 3) | New |
| Dependencies | An item cannot be switched off or removed while something that requires it is on (Booking → Calendar and Email, `email-*` and `tracking` → Email) | The admin host protects enabled dependents |
| Providers in use | A provider selected by a domain, variable or saved credential stays (for example `email-cloudflare` while a domain receives through Cloudflare) | Enforced |
| Last sending provider | Cannot be removed (open question 1 may make it a warning) | Enforced |

**System services.** Not plugins and never removable, on every runtime:

| Service | Workers | Self-hosted Node | Vercel |
| --- | --- | --- | --- |
| Queues (inbound, outbound, agent) | Queue bindings | In-process queues | Vercel Queues or QStash |
| Scheduled jobs | Cron trigger | Node scheduler | `/api/internal/cron/[schedule]` |
| Realtime | `RealtimeHub` Durable Object (must stay exported from `worker.ts`) | WebSocket hub | Polling |
| Rate limiting | Rate limit bindings | Fixed-window limiter | `vercel_rate_limits` table or Upstash |
| DNS management | Cloudflare API, or a manual zone | Same | Same |
| Sign-in, sessions, licensing, plugin host, backups, check page | Core | Core | Core |

Apps reach these only through the system (`getEnv()` and the registers), never by binding name, so the same app works on all three runtimes.

## Registers

Every layer opens **registers**: lists that the layers above add entries to. The owner of a register defines what an entry looks like, checks permissions, and renders or runs it. It never knows who added an entry. An entry disappears when whoever added it is not in the build or is switched off.

This generalizes the existing UI slots (`compose.toolbar`, `message.reader.panel`, `message.list.indicator`, `settings.compose`, `domains.detail`, `admin.page`), which today cover UI only and accept only plugins. Apps and plugins use the same registration API. [Current UI slots](../packages/plugin-sdk/src/ui-types.d.ts)

| Register type | What an entry adds | Example |
| --- | --- | --- |
| UI | A panel, menu item, button or settings section | Email adds its settings sections to Settings |
| Records | Data shown inside someone else's list | Email adds MX, SPF, DKIM and MTA-STS records to a domain's DNS records |
| Features | Actions, jobs, assistant and MCP tools, search sources, importers | Calendar adds its assistant tools; Drive adds an importer |

| Owner | Register | Added by |
| --- | --- | --- |
| System | App menu | Every app |
| System | Settings sections | Every app |
| System | Domain records and domain settings | Email (provider choice, mail DNS records, reports, MTA-STS, tracking address) |
| System | Account setup (strict, runs inside signup) | Email (create the personal mailbox) |
| System | Account events (notices after the fact) | Any app reacting to an account change, for example its own cleanup after `user.deleted` |
| System | Scheduled jobs | Email (mail polling, follow-ups), Calendar (reminders), Drive (retention) |
| System | Assistant and MCP tools | Every app |
| System | Importers | Email, Calendar, Contacts, Drive |
| System | System mail senders | `email-*` connectors (see [System mail](#system-mail)) |
| System | Setup checks | Every app and plugin (see [Check page](#check-page)) |
| Email | Composer toolbar | `tracking`, Calendar (insert availability) |
| Email | Reader panels and attachment actions | `tracking`, Drive (save to Drive), Calendar (RSVP) |
| Email | Mail providers | `email-*` connectors |
| Calendar | Event extras | Video Calls (add video link) |

**Domains.** The domain page shows Email's entries inline in its existing lists (DNS records, settings). There is no separate "Mail" section. Without Email, a domain shows only the domain and its basic DNS. Email's DNS writes still go through the system's DNS service, including the single MX owner check (`publishMx`, `MX_CONFLICT`).

**Accounts.** Creating an account no longer creates a mailbox directly. Signup runs every **account setup** entry as part of the same request. These are not hooks: today's hooks catch and only log errors (`src/lib/plugins/host.ts`), which could leave an account without its mailbox. An account setup entry:

- runs in order, before signup answers, with no silent time-out;
- on failure, fails the signup, and the system removes the half-created account and calls the undo of every entry that already ran;
- is safe to run twice for the same account (a retry after a time-out finds the existing mailbox).

Signup behaves as today: same request, same result, same errors. Account deletion keeps its existing order and checks; apps hook into it the same strict way when their cleanup must succeed.

**Backups stay in the system.** Registers disappear with an absent app, but its tables and files remain. So the list of backed-up tables, the restore order and the coverage check stay in the system permanently, not in registers, and cover every table in the schema whether or not its app is in the build. [Backup groups](../src/lib/backups/table-groups.ts)

## System mail

Mail the system sends on its own behalf (password reset, and later other account notices). Today `sendSystemEmail` guesses the sender: the first admin mailbox on a domain that can send, else `no-reply@<domain>`, through that domain's provider. That makes the system depend on Email. Instead, the sender comes from configuration. [System mail](../src/lib/email/system-mail.ts)

**Variables.** One shared variable, plus one per provider that overrides it for that provider only.

| Variable | Read by |
| --- | --- |
| `SYSTEM_EMAIL_FROM` | Every mail connector, as the fallback |
| `CF_SYSTEM_EMAIL_FROM` | `email-cloudflare` only |
| `RESEND_SYSTEM_EMAIL_FROM` | `email-resend` only |
| `SES_SYSTEM_EMAIL_FROM` | `email-ses` only |
| `SMTP_SYSTEM_EMAIL_FROM` | `email-smtp` only |

- Each connector reads its own variable first, then `SYSTEM_EMAIL_FROM`. It never reads another provider's variable: with Resend, `CF_SYSTEM_EMAIL_FROM` is ignored.
- `CF_EMAIL` is not a sender. It stays the Cloudflare account email used with `CF_API_KEY` for DNS management.
- Provider credentials are unchanged (`RESEND_API_KEY`, `AWS_*`, `SMTP_*`, the `EMAIL` binding), with their existing fallbacks to `app_settings`.
- Values may be a bare address or a display-name form (`Mailflare <no-reply@example.com>`).

**How it is sent.** Each `email-*` connector adds an entry to the system's **system mail senders** register. An entry is usable when its address is set and its domain sends through that connector (and, for Cloudflare, its sending subdomain is enabled). The system takes the first usable entry. It never names Email or a provider.

**When nothing can send.** This includes an installation without Email, since `email-*` connectors require it. Sending connectors stay part of Email on purpose: mail belongs to Email, and the system only uses whatever sender is registered. The reset request still answers 200 and logs a warning (today's behavior); an admin resets the password by hand. The check page shows the missing setting.

**Transition.** Until an installation sets one of the variables, keep today's guess as the fallback so existing installations keep sending reset mail. The check page warns that the guess is in use.

## Check page

One page in Admin (system layer) listing every app and plugin in the build.

| Column | Shows |
| --- | --- |
| Status | OK, warning or missing, from the item's own checks |
| What's missing | Each failed check with how to fix it (which variable, which DNS record, which setting) |
| Version | Installed version |
| Update | Newer version available, and whether other items must update with it |
| Compatibility | Whether the installed versions of the system and of every item it depends on fall in its stated ranges |

**Checks.** Each app and plugin adds entries to the system's **setup checks** register. A check returns `ok`, `warning` or `missing`, a short message and a fix hint. Checks are read-only, time-limited, and run when the page opens or on a refresh button, never on every request. The existing first-setup checks (`getSetupRequirementChecks`) become the system's own entries. [Setup checks](../src/lib/setup/configuration.ts)

Examples:

| Owner | Check |
| --- | --- |
| System | Database and storage reachable; migrations applied; system mail sender usable |
| Email | At least one domain can send; MX points to the selected receiving provider |
| `email-resend` | API key set; each Resend domain verified; webhook present |
| `email-ses` | AWS credentials valid; required permissions; receipt rule present |
| `email-smtp`, `email-imap` | Connection succeeds |
| Calendar | Reminders job registered; CalDAV reachable when enabled |
| Drive | Upload origin allowed in `connect-src` |
| `tracking` | Pixel host attached for each domain that has one |

**Updates.** First-party plugins ship with Mailflare, so an update is the existing self-update. The page reads the upstream versions of each package and shows which items changed and in what order they must update. Third-party plugins (later) would read their own source. The page only reports; updating stays the existing admin action.

## Versions and compatibility

Every app and plugin has its own version (semver) and states which versions of the system and of other items it works with.

```json
"mailflare": {
	"id": "email-resend",
	"kind": "provider",
	"mailflare": "^0.6.0",
	"requires": { "app-email": "^2.0.0" },
	"uses": { "app-contacts": "^1.0.0" }
}
```

- `mailflare` is the system range (it exists today as `>=0.1.0`).
- `requires` and `uses` become maps from id to version range (today `requires` is a list of ids). The resolver reads both shapes during the transition.
- The resolver fails the build when a hard range is not met, naming both sides ("Email 2.1.0 needs the system ^0.6.0; this build has 0.5.8"). An unmet `uses` range only turns the soft link off and shows a warning.
- Example: the system changes in 0.6.0 in a way Email must follow. The new Email release states `"mailflare": "^0.6.0"`. The check page shows that Email's update needs the system update first.
- Services between apps keep their own version in the name (`meetings.v1`), so a provider can offer `v1` and `v2` side by side while consumers move.
- A major version bump means a breaking change for dependents; minor and patch must not break them.

## Extend the current plugin host

1. **One catalog and one admin workflow.** Add `kind: "app"` to the existing package manifest, and `uses` next to `requires`, both as maps from id to version range (see [Versions and compatibility](#versions-and-compatibility)). Reuse npm workspaces, the build resolver, `mailflare.plugins.json`, `plugin_states`, audit records and Admin → Plugins. Separate the rules for apps, features and connectors explicitly: today the admin host treats every non-feature as a connector when deciding whether it can be switched off, and the next-build calculation and removal checks branch on that too. The resolver rejects an app that `requires` a plugin, and a cycle of hard dependencies. [Resolver](../scripts/resolve-plugins.mjs) · [Admin actions](../src/lib/plugins/admin.ts) · [List rules](../src/lib/plugins/list-utils.ts)
2. **Registers.** Generalize UI slots into the three register kinds above, with typed entry shapes in the SDK. The resolver generates the registered entries per build, as it does for slots today, so an absent app leaves nothing behind.
3. **Mount apps at their existing addresses.** Each app manifest has its entry route, translated label, icon, ordering, account-access check, owned routes and dependencies. Keep thin framework entry files at existing paths, each delegating through a generated, statically selected entry (including layout and loading boundaries). Keep server handlers separate from lazy browser entries. Reject route collisions and reserved system paths during resolution. Extend the import guard to every new entry: a build without Drive contains no Drive page, handler or job, even through imports from Settings or the reader. Preserve route-specific HTTP methods, response shapes, streaming, upload handling and cache headers. [Resolver and import rules](../scripts/resolve-plugins-utils.mjs)
4. **One account-aware availability check.** Combine build inclusion, installation enablement, dependencies, account permissions and license checks on the server. Return only the current account's visible entries to the shell; refresh on account switch or plugin changes. Apply the same check to direct URLs, APIs, tools and jobs. Keep today's 401/403 behavior. For an unavailable app, hide its entries and have its route adapter return the agreed unavailable response. Public links still check the resource, owner and token on every request. Preserve each app's authentication rules at its adapter: the generic plugin route requires a primary-admin `plugins` API key, while Calendar accepts calendar-scoped keys and checks mailbox send authority separately. [Browser discovery](../src/app/api/plugins/route.ts) · [Plugin routes](../src/lib/plugins/routes.ts) · [Calendar authorization](../src/lib/calendar/api-auth.ts)
5. **Keep the shell small.** Keep the existing menu order, mobile layout, focus behavior, prefetch and deep links. Calendar and Drive currently mount the floating composer, mailbox context and mail search directly; Email supplies those as register entries instead. [Calendar layout](../src/app/(calendar)/layout.tsx) · [Drive layout](../src/app/(drive)/layout.tsx)
6. **Give apps narrow data access.** The SDK exposes restricted SQL and the import guard rejects core imports, so moving Drizzle code into a package as-is would fail. Start with system adapters that call the existing queries through typed operations, such as reserving a slot for all hosts or opening an attachment as the current mailbox user. Move app-owned queries behind these boundaries step by step. Keep shared rules in system services: mailbox access, draft privacy, checking every stored-file reference before deletion. Tables stay in the core schema and migrations, as Tracking's did. [SDK context](../packages/plugin-sdk/src/types.d.ts) · [Table guard](../src/lib/plugins/context-utils.ts)

## How apps talk to each other

| Need | Mechanism | Example |
| --- | --- | --- |
| An app cannot work without another | `requires` | Booking requires Calendar and Email. The resolver validates the build and the admin host protects an enabled dependent |
| An app works better with another | `uses`, plus a register entry or service the app checks before showing the action | Calendar shows **Add video call** only when Video Calls is available |
| A caller needs an answer to finish an action | A typed, versioned service declared by provider and consumer, resolved by the host | Calendar asks for a meeting link; Booking asks Calendar to claim a slot for all hosts in one operation; Calendar asks Email to send an invitation |
| Others may react to finished work | Existing hooks, or a queued job when delivery needs retries | Account notices such as `user.deleted`, optional enrichment after mail delivery |

Put service input, output and error types in the SDK, and the implementation in the provider app. Resolve only compatible providers that are enabled and authorized for the operation. Pass the actor, mailbox and credential scope derived by the host; the provider checks resource ownership. Jobs carry a narrow system identity, public booking a booking-specific grant: a public request never gets a host user's general send or calendar authority. For soft dependencies, check availability before showing the action and handle the provider disappearing between showing and saving. Start with one meeting provider; if several qualify later, require an explicit choice and save it with the meeting.

**Calendar → Video Calls.** First contract: `meetings.v1.ensureLink({ eventRef, startsAt, endsAt, requestId }) → { meetingId, joinUrl }`. Calendar owns the event and its reference to the meeting. Video Calls owns room creation and provider credentials.

1. A user with event-write permission chooses **Add video call**. Calendar runs its existing attendee, mailbox and suppression checks before creating anything external.
2. Save the event and a pending meeting request together, with a stable event ID and request ID that survive retries. A retry after a timeout must return the same room, even if the provider already created it.
3. Save the provider ID, meeting ID and participant-safe join URL. Show the URL and include it in the invite and feed, keeping any physical location. Keep organizer controls and credentials private. Existing imported meeting URLs stay readable; the ICS importer already recognizes join information. [Calendar import](../src/lib/calendar/ics-import.ts)
4. Send invitations once the link is saved. If creation fails, show the saved event with a retry action and an explicit option to send without a link. The ordinary event path stays as it is. [Event creation and invitations](../src/app/api/calendar/events/route.ts)
5. First version: one room per recurring series. Store its provider identity for updates and cancellation. A disabled provider still lets the event and saved URL be read. Reconcile pending operations on re-enable; make cancellation safe to retry. Booking can request the same Calendar operation later, after it wins the slot.

## Migration sequence

Every step's condition for moving on also includes the [existing-install test](#existing-installations-must-not-break).

| Step | Deliverable | Condition for moving on |
| --- | --- | --- |
| 1a. App catalog | `kind: "app"`, `uses`, `defaultEnabled`, dependency direction checks, the rule that the usage check never drops an app, a missing list file building `full`, the runtime check reading `plugin_states`, nothing running for built-but-off items, the [Required](#required) rules (including forcing storage at build time and keeping at least one app on), empty `plugin-app-*` packages registered for the five apps | Resolver accepts the all-app build and rejects app → plugin dependencies and hard cycles. An existing installation keeps every app after two updates in a row. A new app in the `full` preset arrives off. Across a self-update (file dropped, `full` build, file rewritten, trimmed build) an admin-installed non-legacy item never disappears and an admin-removed legacy item never reappears. The `full` build still fits the Worker size limit |
| 1b. Registers | Generalize UI slots into UI, records and features registers; existing slots keep working | Tracking still renders in every slot it uses today |
| 1c. Availability check | Account-aware check for routes, APIs, tools and jobs | Existing users see the same five entries under current permissions; 401/403 unchanged |
| 1d. Route adapters | Existing routes and layouts delegate through generated entries, implementations unchanged | Login, PWA launch, direct URLs, browser back and mobile account switching still work |
| 1e. Versions and check page | Version ranges in manifests, resolver range checks, setup checks register, the Admin check page with versions and updates | A deliberately incompatible range fails the build with both names. The page lists every item with status, version and update |
| 1f. System mail | `SYSTEM_EMAIL_FROM` and per-provider variables, system mail senders register, today's guess kept as fallback | Reset mail still arrives on an installation with no new variable set, and from the configured address once set. A provider never reads another provider's variable |
| 2. Contacts pilot | Move Contacts UI, lookup and import. Split CardDAV address-book handling behind its existing dispatcher. Give Email a scoped lookup and keep delivery-critical relationship data reachable | Mail still sends to a typed address without Contacts. Shared-mailbox suggestions, blocks, spam scoring and CardDAV behave as before |
| 3. Calendar and Booking | Move event operations, RSVP, feeds, reminders and CalDAV. Register calendar tools with existing confirmation rules. Extract Booking with Calendar availability and atomic reservation | Public `/book/…` and `/c/…` links work. Two guests racing for a slot cannot both win. Co-host checks, recurrence and confirmation to the booker only survive |
| 4. Video Calls slice | Meeting contract and one provider, connected to event creation, invites and editing | Calendar works with the provider present, absent or disabled. A timeout and resubmission give one event and one room. Each attendee gets one invitation |
| 5. Drive | Move Drive UI, file handlers, imports, public shares and retention. Expose permission-checked attachment and save operations | `/d/…` links and resumable uploads work. Deleting an attachment or Drive item keeps a blob the other app still references, including when either app is absent |
| 6. Email | Move mailboxes, transport, routing, deliverability, inbox, composer, reader, mail settings and JMAP behind the app. Domain mail settings and records move into the domain registers; mailbox creation moves to the account setup register. Audit imports from the shell, mobile, assistant, JMAP and transport entry points. Keep Tracking's slots and hooks | Existing users keep `/inbox`, shortcuts, draft privacy, sends, inbound delivery and JMAP sync. The domain page shows the same records and settings. Signup still creates the personal mailbox |

Contacts is the pilot because its page is already a thin wrapper and its composer integration exercises a real boundary. Email comes last because login, onboarding and the PWA launch target assume `/inbox`. Packaging Email and allowing an installation to turn it off are separate milestones. Before allowing the latter, choose a reachable landing app for each account, including a system landing page when it can reach none. [Contacts page](../src/app/(dashboard)/contacts/page.tsx) · [Login guard](../src/components/auth/auth-guard.tsx) · [PWA manifest](../src/app/manifest.ts)

## Upgrades, rollback and release criteria

- Mark former core apps as legacy for the transition. The resolver includes previously unknown legacy IDs on upgrade, which protects the first build only, so the usage check must never drop an app an installation already has (see [Existing installations must not break](#existing-installations-must-not-break)). App usage detectors still exist, to show the admin what removing an app would affect: entitlement and reachable entry points, stored records, active public shares, booking links, enabled DAV sync, configured mailboxes and pending jobs. An empty calendar can still belong to someone entitled to start using it. Keep the admin's `include` list and the `minimal`, `legacy` and `full` presets; `full` includes new apps, which stay off until an admin turns them on. Surface redeploy requirements through the existing admin UI. [Plugin upgrade rules](PLUGINS.md) · [Usage detection](../src/lib/plugins/usage.ts)
- Show concrete blockers before disabling or removing an app that serves public URLs, has hard dependents or has unfinished work. For an intentional disable, stop accepting new work and finish or durably defer existing jobs. Keep IDs, share tokens, sync tokens, object references and rows across disable, omission, re-enable and rollback. Account deletion, storage reference checks and backup/restore must still cover retained data when an app is absent.
- Leave historical migrations, backup groups and change-log triggers intact during extraction. If meeting persistence adds tables or columns, ship additive SQLite/D1, PostgreSQL and MySQL migrations, regenerate bundles and include new tables in backup and restore order. Test restoring a pre-extraction backup and one made while an app is absent. [Backup groups](../src/lib/backups/table-groups.ts)
- Test Workers, self-hosted Node and Vercel. DAV uses special runtime entry points for methods outside Next route handlers, and cron enters from all three runtimes. Keep discovery, authenticated protocol methods, job cadence and exactly one owner per job. Test the all-app build, each app omitted, restricted accounts and an upgrade followed by rollback. Inspect browser, server and job bundles for leftover app code. [Worker entry](../worker.ts) · [Vercel DAV entry](../server/runtime/vercel-dav-page.ts) · [Scheduled jobs](../src/lib/scheduled/jobs.ts)
- Start parity coverage with the existing cases for [booking conflicts](../tests/booking-create-conflict.test.mjs), [Drive object retention](../tests/drive-shared-objects.test.mjs), [shared-mailbox contacts](../tests/shared-mailbox-contacts.test.mjs), [DAV operations](../tests/dav-handler.test.mjs) and [plugin selection](../tests/plugin-list.test.mjs). Add cases for missing providers, disable during a request, retries after partial success, account switching on a warm client, and an app that requires a plugin (must fail to resolve).

## Decided

- Existing installations must not break: every step ships on its own, keeps data, links and APIs unchanged, and passes the existing-install test.
- Apps are never removed automatically; only an admin removes one. New apps can be in a build but start off. **Override past decision** (approved by the owner, 2026-12-10): PLUGINS-IMPL.md "Owner approvals" says existing installs keep a plugin only if the feature is used, applied automatically (PLUGINS.md §10.3, usage signals per feature). For apps this no longer applies; features and connectors keep it.
- Admin choices live in the database (`plugin_states`); the list file is only a build copy. A missing list file builds `full`, and the runtime check shows only what the admin turned on. **Override past decision** (approved by the owner, 2026-12-10): the missing-file build used `legacy` (PLUGINS-IMPL.md "Self-update and the list file").
- Always required: one database, one storage, at least one app on, a landing app per account, Email during the move, dependencies of anything on, providers in use. The build fails or the admin page refuses, with the reason. Queues, scheduled jobs, realtime, rate limiting, DNS management, sign-in, licensing, the plugin host, backups and the check page are system services, never plugins.
- Providers have no switch; they are turned on by being selected in their app's or the system's settings. Being in a build never runs a plugin's install step, migrations or jobs.
- Backup tables, restore order and the coverage check stay in the system permanently, covering every table whether or not its app is in the build.
- Mailbox creation on signup is a strict account setup step: a failure fails the signup and undoes it.
- The reset email needs Email and a sender; without them an admin resets passwords by hand. Sending connectors stay part of Email.
- Three layers (system, apps, plugins); dependencies point only down. A plugin may require an app; an app never requires a plugin; the system never requires an app.
- Domains and accounts belong to the system. Mailboxes, sending, receiving and the rest of mail belong to Email.
- Storage and the database are system services; apps never name a connector.
- Every package has a kind: `app` (new), `feature`, `provider` or `database`, each with its own rules.
- Registers (UI, records, features) are how anything adds to a layer below it. Email's domain records and settings appear inline on the domain page.
- System mail uses `SYSTEM_EMAIL_FROM` plus per-provider variables that apply to their own provider only.
- An Admin check page shows every app and plugin with its status, what is missing, its version and available updates.
- Every app and plugin states compatible version ranges for the system and for the items it depends on.

## Open questions

1. **Last sending connector guard.** PLUGINS.md §6.2 "System mail cannot break" blocks removing the last sending connector. With system mail configured separately and shown on the check page, that block could become a warning. **Override past decision** if adopted; needs the owner's approval.
2. **Booking as its own plugin.** Booking stays separate from Calendar and cannot be installed without Calendar and Email.
3. **Email always on during the move.** Email cannot be switched off while apps are being extracted. Whether an installation may run without Email is decided later.
4. **Video Calls optional.** Calendar works without it. If several video providers are ever installed, the user picks one per meeting and the choice is saved with it.
5. **Where the check page lives in Admin.** Extend the existing Admin → Plugins page, or a separate Admin page.
6. Any further change to the usage-based upgrade policy for features and connectors.

The implementation log records approval through connector Phase 4 and a deferred third-party sandbox; app extraction is a new workstream. Behavior worth preserving is documented in the SDK/host commit `2d884c3d6`, the Contacts introduction `6811563ec`, the Booking introduction `0912416ec` and the shared Drive attachment change `d4e6a3d19`. [Existing approvals](PLUGINS-IMPL.md)
