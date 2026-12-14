# Release 0.6.0 and the move to the organization

What is left before `plugin-impl` ships, and the plan to move Mailflare and every plugin to the GitHub organization `coworkinc` (name may still change). Written 2026-12-11. Implementation log: [PLUGINS-IMPL.md](PLUGINS-IMPL.md).

## Part 1: before releasing `plugin-impl`

### Done

- Docker builds download listed plugins, install them and ship `external/` (`8bfcb804`). Not yet proven with a real `docker build`.
- `main` merged in, 0.6.0 changelog, test fixes, release checks recorded (see PLUGINS-IMPL.md, "Release checks").
- Config file in the new format: `{ "plugins": { "app-email": "1.0.0" } }` (see [Config file](#config-file)).
- Old local branch `plugin-imp` deleted (it held nothing new).
- Update address switched to `coworkinc/mailflare` (step 0 of the move, see below).

### Needs the owner

- Docker build with a listed plugin; commands in PLUGINS-IMPL.md, "Release checks" (Docker Desktop must be running).
- MySQL `db:smoke` (needs Docker or a MySQL server).
- Existing-install test on Workers (D1) and Vercel: update a copy of real `main` data to the branch, check, roll back, check again.
- "Remove data" for Email on Cloudflare D1.
- Skipped on purpose (owner): Resend and Amazon SES real-account tests.

### To fix

- 12 new lint errors: 11 in the Calls Cloudflare plugin, 1 in a moved domains file.
- A backup made on the branch, restored on `main`, says only "not a valid Mailflare backup". The refusal is right; the message should say it was made on a newer version.
- The Bookings page shows "Could not load upcoming events" when Calendar is off. Bookings still work.

### Release steps

1. One pull request from `plugin-impl` to `main`. Merging deploys, so it waits for the owner's OK.
2. Right after the merge, publish the GitHub release `v0.6.0`. The update check and the Docker image now go by published releases: without it, installations are not offered the update and no image is built.

## Part 2: moving to the organization

### Decided (owner, 2026-12-11)

- Mailflare and every plugin move to the organization `coworkinc`, each plugin in its own repository.
- Mailflare checks `coworkinc/mailflare` releases for updates. Each plugin checks its own repository's releases.
- Plugin names follow `coworkinc-{type}-{name}`. In the config, a name without `/` is that repository in the main organization; `owner/name` (for example `hieunc229/coworkinc-video-google`) is that repository on that GitHub account.
- The config lists each plugin at one exact version: `{ "plugins": { "coworkinc-app-email": "1.0.0" } }`. No `latest`, no ranges. A plugin catalog will help people find and install plugins.
- Mailflare is the reference. A plugin says which Mailflare and which other plugins it needs. If they do not match, show an error with the version it needs and the version installed. Never pick an older plugin release on its own. Updating goes Mailflare first, then the plugin.
- If GitHub (or the source) is down, the build stops.
- Dev and build download what is missing and skip what is already downloaded.
- Each plugin owns its MCP tools, settings, registers and its tests. Tests run from the main app after everything is downloaded.

### Config file

Built on `plugin-impl` (before the move):

- `{ "plugins": { "<name>": "1.2.3", "<owner>/<name>": "2.0.0" } }`. Empty or missing: every plugin Mailflare ships, at the version it ships. The old list of ids is still read.
- A listed plugin that Mailflare does not ship in `packages/` is downloaded from its repository at tag `v<version>`; a missing release or source stops the build with the plugin, version and repository named.
- A plugin Mailflare ships in `packages/` must be listed at the shipped version and without an owner. Another version stops the build, naming both versions. Reason: npm cannot install two copies of the same plugin side by side. This goes away once the plugin leaves `packages/`.
- The main organization is one constant, `PLUGIN_ORGANIZATION` (`scripts/resolve-plugins-utils.mjs` and `src/lib/plugins/list-utils.ts`, kept equal by a test).

### Step 0: last release from the old repository (must be done first)

**Stop rule:** do not move anything until step 0 is released, or existing installations won't know where to look for the next update.

A last release, published from `hieunc229/mailflare`, that points every installation to `coworkinc/mailflare`. Installations get it through their normal update.

Built on `plugin-impl` (ships with 0.6.0):

- `src/lib/system/upstream.ts`, `src/app/api/admin/update/utils.ts`: update check reads `coworkinc/mailflare`.
- `.github/workflows/deploy-update.yml`: default `UPDATE_SOURCE_REPOSITORY` is `coworkinc/mailflare`.
- `src/lib/plugins/github-list.ts`: never commits the plugin list to either name of the source repository.
- Tests follow.

Left on purpose for the move itself:

- `docker-compose.image.yml` and the Docker docs: the image is published under the repository's name, so `ghcr.io/coworkinc/mailflare` only exists after the transfer.
- `.github/workflows/checks.yml` and `docker-image.yml` guards: changing them now would stop the checks and the image for this release.

To finish step 0: publish the `v0.6.0` release on `hieunc229/mailflare`, then transfer soon after (until then, updated installations see no update).

### To do on the move

Steps 1-5 are done (the repository was transferred). Step 6: the new address is set up; publishing to the old one is still open, see [move-progress.md](move-progress.md), "Repository move".

**Repository and links**

1. Check step 0 is released. If not, stop: installations would not know where to look for updates.
2. Move the repository with GitHub's **Transfer**, not by creating a new one and pushing. GitHub then forwards `hieunc229/mailflare` (git and API) to `coworkinc/mailflare`, so installations that missed step 0 keep updating.
3. Never create a new `hieunc229/mailflare` afterwards: that breaks the forwarding.
4. `.github/workflows/checks.yml` and `docker-image.yml`: change their `if: github.repository == 'hieunc229/mailflare'` guards in the same commit as the move. Not in step 0: there they would switch off the checks and the image build for that last release.
5. Replace links: `README.md` (including deploy buttons), `.github/SECURITY.md`, `docs/deployment.md`, `docs/deploy-cloudflare.md`, `docs/deploy-docker.md`, `docs/deploy-vercel.md`, `docker-compose.image.yml`, the Discussions link in `src/components/apps-menu.tsx`.

**Docker image**

6. Publish to `ghcr.io/coworkinc/mailflare` only, with a note in the Docker docs telling users to switch. The old `ghcr.io/hieunc229/mailflare` gets no new images (owner, 2026-12-14; replaces "keep publishing to the old address for a while").

**Plugin names**

7. Rename plugin ids to `coworkinc-{type}-{name}` (today `app-email`, `tracking`, `db-d1` …). The old id is stored in many places, so an old-to-new map must be applied once on read:
   - installations' `mailflare.config.json`
   - database rows keyed by plugin id (on/off state, settings, the `plugin_migrations` ledger)
   - backup headers (a backup made before the rename must still restore)
   - `requires` / `uses` in every manifest

**Each plugin to its own repository** (one at a time)

8. Create the repository, set `repository` in its manifest, tag `v<version>`, publish a release.
9. The first release in its own repository must be the version Mailflare last shipped (today 1.0.0), so installations whose config already lists that version download the same code.
10. Do not bump a plugin's version while it still ships in `packages/`: an installation's config keeps the old number, and its next build would stop.
11. Move its tests from `tests/` into the plugin repository (110 test files point at `packages/plugin-…` paths today), then take it out of `packages/`.
12. Make the test command also run the tests of downloaded plugins (`external/*/tests`).

**Builds**

13. Cloudflare and Vercel builds install packages (`npm ci`) before the build downloads plugins, so a downloaded plugin is not linked and the build fails. Docker already handles this. Must be fixed before the first plugin leaves `packages/` (see questions).
14. Plugin repositories must be public: downloads and release checks do not sign in to GitHub.

### Questions to answer

1. Once plugins no longer ship inside Mailflare, what does an installation with no config, or `{}`, get? Today it means "every plugin Mailflare ships", which would become nothing. Suggestion: each Mailflare release carries a default list of plugins and exact versions, used when the installation has none.
2. How should Cloudflare and Vercel builds link downloaded plugins? Suggestion: the download step runs `npm install` itself when it downloaded something.
3. Which `{type}` word does each kind get? Kinds today: app, feature (tracking), database, mail provider (`email-*`), storage, calls. For example, is tracking `coworkinc-feature-tracking`?
4. Should release checks use a GitHub token when one is set? Without one, GitHub allows about 60 requests an hour per server address, and Cloudflare servers share addresses, so checks can fail.
5. Are private plugin repositories needed? Today they cannot be downloaded or checked.
6. ~~How long should the Docker image keep going to the old `ghcr.io/hieunc229/mailflare` address?~~ Answered (owner, 2026-12-14): it stops now; only the new address is published.
