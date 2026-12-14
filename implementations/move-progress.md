# Move progress: plugins to their own repositories

Plan: [move.md](move.md). Read this file first, then continue from "Next". Update it after every step.

## Scope (owner, 2026-12-14)

- Move every package in `packages/` to its own repository in `coworkinc`.
- The Mailflare repository itself is **not** moved yet.

## Checked (2026-12-14)

- Step 0 is released: `v0.6.0` on `hieunc229/mailflare`.
- `gh` account `hieunc229` is admin of `coworkinc`. The organization holds only `mailflare-multi-tenant`: no plugin repository yet.
- Mailflare is public, AGPL-3.0. No package has its own LICENSE file or `repository` field.
- 26 packages, all at 1.0.0.
- `app-launcher` was added after `v0.6.0` (not in any release).
- `plugin-sdk` cannot leave yet: it imports Mailflare's `src/` (`mail-types.d.ts`, `host/` facades).
- A downloaded plugin's id must equal its repository name (`fetch-plugins-utils.mjs`, `list-utils.ts`), so final names need move.md step 7 (rename ids) first.
- move.md step 13 (Cloudflare/Vercel do not link downloaded plugins) is not fixed: nothing can be removed from `packages/` before it is.
- 110+ test files point at `packages/plugin-…` paths.
- The working tree holds uncommitted IMAP/SMTP/SDK work that is not part of the move.

## Decisions

Waiting for the owner:

1. Repository names: final `coworkinc-{type}-{name}` (needs the id rename first) or today's ids.
2. Only copy the code now, or also remove it from `packages/`.
3. Create the repositories as public.

## Status

No repository created. No code changed.

## Next

Get the decisions above, then per plugin: create the repository, set `repository` in its manifest, tag `v1.0.0`, publish the release, mark it here.

| Package | Repository | Released |
| --- | --- | --- |
| plugin-app-booking | | |
| plugin-app-calendar | | |
| plugin-app-calls | | |
| plugin-app-contacts | | |
| plugin-app-drive | | |
| plugin-app-email | | |
| plugin-app-launcher | | |
| plugin-calls-cloudflare | | |
| plugin-calls-jitsi | | |
| plugin-db-d1 | | |
| plugin-db-libsql | | |
| plugin-db-mysql | | |
| plugin-db-neon | | |
| plugin-db-pglite | | |
| plugin-db-planetscale | | |
| plugin-db-postgres | | |
| plugin-db-postgres-js | | |
| plugin-email-cloudflare | | |
| plugin-email-imap | | |
| plugin-email-resend | | |
| plugin-email-ses | | |
| plugin-email-smtp | | |
| plugin-storage-r2 | | |
| plugin-tracking | | |
| plugin-sdk | stays for now | |
