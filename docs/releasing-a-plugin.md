# Releasing a plugin

Every plugin and app lives in its own git repository and is installed at an exact release. This page is for plugin authors and administrators.

The official ones are `coworkinc/plugin-<id>` (for example `coworkinc/plugin-app-booking`). The plugin SDK is part of Mailflare itself, in `src/plugins/sdk`.

## What a plugin repository holds

The repository root is the plugin package: `package.json`, `src/`, and for an app that owns tables, `migrations/{sqlite,pg,mysql}/`. The `mailflare` block of `package.json` is the manifest:

| Field | Meaning |
| --- | --- |
| `id`, `name`, `kind` | Identity. `kind` is `app`, `feature`, `provider` or `database` |
| `description` | Short text, shown on the plugin's card |
| `author` | Optional plain text for the plugin page: who made it (up to 80 characters, for example `Cowork Inc`). The job that builds `extensions.json` copies it from the latest release's `package.json`. The page text is the `README.md` of the plugin's repository, read when the page opens and shown as markdown |
| `repository` | `owner/repository` where releases are published. Needed for Admin → System to offer upgrades |
| `mailflare` | Range of Mailflare versions it works with, for example `>=0.5.0` |
| `sdk` | Range of the plugin SDK it works with, for example `^1.0.0` |
| `requires`, `uses` | Other plugins, as id to version range. `requires` is hard, `uses` is a soft link |
| `tables`, `files` | Apps only: owned tables, and the columns that hold object-storage keys (so a backup can list them) |
| `isolated` | Apps only: the resolver refuses any import of core code (`@/…`) |
| `app` | Apps only: how it opens, see [An app with its own page](#an-app-with-its-own-page-and-menu-entry) |

An app never imports another app. It talks to others through services (`getService(env, "calendar.v1")`, null when absent) or register entries.

## An app with its own page and menu entry

An app is found by Mailflare from its own `package.json` and `mailflare.config.json` alone. Nothing inside Mailflare names it: no file in `src/app`, no list.

```json
"mailflare": {
	"id": "app-notes",
	"name": "Notes",
	"kind": "app",
	"app": {
		"href": "/notes",
		"menu": true,
		"order": 70,
		"icon": "icon.png",
		"pages": ["/n"],
		"routes": ["notes-api"]
	}
}
```

| `app` field | Meaning |
| --- | --- |
| `href` | Where it opens. The app owns this address and everything below it |
| `name` (the plugin's own) | The name in the menu and the page title. Used when there is no `labelKey` |
| `labelKey` | Optional. A translation key of Mailflare, for the official apps. An unknown key shows as it is |
| `icon` | An image in the package (default `icon.png`) or an https address |
| `menu`, `order` | Listed in the app menu and the Launcher, lowest `order` first (default 100) |
| `pages` | More address prefixes the app owns, each with everything below it |
| `routes` | Folders under `/api` the app owns |

**Screens.** `exports["./pages"]` is a file with `"use client"` whose default export maps an address to a screen. The key is the address without its first slash: `notes` is `/notes`, `notes/[id]` is `/notes/5`, `notes/[...rest]` is any depth. The values of `[id]` arrive in the `params` prop. A key `layout` is the frame around every screen: put `AuthGuard` in it (from `@mailflare/plugin-sdk/host/components/auth/auth-guard`; `mode="public"` for pages anyone may open), the header, the sidebar. Without a `layout` the screens are shown to signed-in accounts only, on a plain page. `settings` is the app's settings screen in Admin → System, not an address. An address with no screen shows "not found".

**API.** `exports["./routes"]` is a file whose default export maps a path below `/api` to a module of handlers (`GET`, `POST`, …): `"notes-api/items/[id]": itemRoute`. The path must be inside one of the `routes` folders. Each handler checks who is asking itself, like any Mailflare route; a switched-off app answers 404 for all of them.

**Addresses: first in, first served.** The app that is already there keeps its address; the newcomer is refused with a message that names who has it. An address is taken when Mailflare serves it itself (`/login`, `/settings/…`, `/admin`, `/api`, a file in `public`, …), when another app claims it or a page inside it, or when another app uses the same first word for its API routes (a page `/jmap` while Email serves `/jmap`). The same rule is applied three times: `npm run db:bundle` stops with the message; Admin → System lists a release that takes a used address as "does not fit" with the reason, and the only option is to cancel; and Admin → System refuses to install such an app. Admin → System also keeps a health line, "App addresses are free", for apps waiting to be installed. Official releases listed in `coworkinc/extensions` carry no address list, so they are only checked at build time. The app is shown to an account only while it is on (`Admin → System`).

Mailflare's own apps keep small files in `src/app` that open their screens; they are not needed for a new app.

## A mail service, a database or file storage

None of these needs a change to Mailflare. The plugin is listed in `mailflare.config.json` like any other and found by what it exports.

- **Mail service.** `kind: "provider"`, `sends: true`, and `exports` has `"./mail"` with `defineMailConnector` from `@mailflare/plugin-sdk/mail`. The provider id is the plugin id without `email-`, or `mailflare.provider`. Domains save that id as their sending or receiving provider. The connector sets its name, `check`, `setup`, `send` and the `inbound` and `events` routes; settings are environment variables. Example: `packages/plugin-email-smtp`.
- **Database.** `kind: "database"`, `mailflare.driver` and `exports` `"./driver"` with `defineDatabaseDriver`. Besides `load` (the library) it gives `open(options, library)`, which returns a `SqlExecutor`: run one statement with its parameters and return rows. Selected with `DATABASE_DRIVER`. Check it with `npm run db:smoke -- <DATABASE_URL> <driver>`. Example: `packages/plugin-db-neon`.
- **File storage.** `exports` `"./platform"` with `defineStorageConnector`: `id`, `name`, `open(env)` returning a bucket (`get`, `head`, `put`, `delete`, `list`, multipart; `src/lib/storage/b2-bucket.ts` shows the shape) and optionally `configured(env)`. Selected with `MAILFLARE_STORAGE=<id>`. Example: `packages/plugin-storage-r2`.

## Publish a release

1. Set `version` in `package.json` and add migrations for new columns or tables (new numbered files in all three dialects; never edit `0000_baseline.sql`).
2. Tag the commit `v<version>` (for example `v1.2.0`) and publish a GitHub release for the tag. The release notes are shown to the administrator.
3. Keep the version in `package.json` equal to the tag. A tag that holds another version, or another plugin id, is refused when installed.

## Install a release

`mailflare.config.json` lists every plugin to build, each at one exact version:

```json
{
	"plugins": {
		"app-email": "1.0.0",
		"app-example": "1.2.0",
		"acme/app-other": "2.0.1"
	}
}
```

- A name without an owner (`app-example`) is the repository of that name in the main organization (`coworkinc`).
- `owner/name` (`acme/app-other`) is the repository `name` on that GitHub account. The plugin id is `name`.
- Versions are exact (`1.2.0`), never a range or `latest`.
- An empty list (`{}`) or no file builds the starter set: the official plugins at the default version of this Mailflare release (`DEFAULT_PLUGINS` in `scripts/resolve-plugins-utils.mjs`). That set is only a starting point; once a list names plugins, the list is final.

The build runs `node scripts/fetch-plugins.mjs`, which downloads the plugins the list names plus the whole starter set (so a backup of any starter app can always be read), and the plugins the environment needs: it clones tag `v<version>` into `packages/plugin-<id>` (gitignored). A folder whose `package.json` already has that version (and repository) is left as it is, a folder with `.git` is never touched, and nothing else is deleted. If the source cannot be reached or the release is not there, the build stops.

The list decides what is built, not what is downloaded: a starter plugin the list leaves out is downloaded but not built. A plugin that is not in the starter set and owns tables can only be removed together with its data, because Mailflare could not find that data afterwards. Besides the list, the build adds what its environment cannot do without: `db-d1` unless `DATABASE_URL` or `DATABASE_DRIVER` names a database, and the storage plugin `MAILFLARE_STORAGE` or the storage variables name (`storage-r2` on Workers). A connector for a database you name is not guessed: if it is not in the list, the build stops and says which plugin to add (for example `db-postgres`). A plugin that `requires` another one that the list lacks stops the build the same way. `npm run db:bundle` does the download, and the dev, build and test commands run it first.

## Change a plugin

Clone its repository into `packages/plugin-<id>`. A folder with `.git` is used as it is, so the list must name that plugin without an owner and at the checkout's version; another version stops the build with both versions named. Commit and publish the release from that folder.

### Docker

`docker build` downloads the listed plugins itself, so the list file is all you change. The image build installs `git`, downloads the plugins into `packages/`, installs whatever they need, and ships `packages/` in the final image. `packages/` on your computer is not copied into the image (`.dockerignore`): the image always follows the list, so local changes to a plugin are not in it. If a build cannot reach GitHub, point it at a mirror that holds `<owner>/<repository>.git`:

```bash
docker build --build-arg MAILFLARE_PLUGIN_REPOSITORY_BASE=https://git.example.com .
```

## Renaming a plugin

A plugin may change its name, its source or its id. In the plugin's `package.json`:

```json
"mailflare": { "id": "email-tracking", "oldNames": ["tracking"] }
```

- Add the old id to `mailflare.oldNames` and keep **every** old id, not only the last. Raise the version and publish a release.
- The plugin list (`extensions.json`) carries `oldNames`. It refuses a name that belongs to two plugins, or that is the id of a plugin in the list.
- Admin → System compares installed plugins with the list by id and by `oldNames`, and shows a rename as an **update**. Updating replaces the entry in `mailflare.config.json` (new id, source and version) in the same save. Until then the installation keeps building the old id and version.
- A plugin whose `requires` or `uses` names an old id keeps working: the build reads it as the new id.
- After the id changed, what is stored under the old id moves to the new one before plugin migrations run: the on/off state (`plugin_states`), the migration ledger (`plugin_migrations`, so no migration runs twice) and the plugin's records (`plugin_records`). It is safe to run twice, works on SQLite, PostgreSQL and MySQL, and a row the new id already has is kept. Backups made under the old id still restore. Object storage is not keyed by plugin id.
- Any plugin can change its id, including the main apps. List every former id in `mailflare.oldNames`: Mailflare answers to an old id (routes, pages, settings, landing app, `entry` in `mailflare.config.json`) by the plugin that lists it. Release a renamed plugin with a `mailflare` range that needs a Mailflare version that knows this, so an older Mailflare refuses it.
- Not supported: moving a plugin out of the `coworkinc` organization is not supported either: the plugin list only reads that organization.
- `tracking` → `email-tracking` is built in (`RENAMED_PLUGINS`) from before plugins carried `oldNames`; a new rename never adds to that list.

## Install, update and remove (Admin → System)

The plugin list in [`coworkinc/extensions`](https://github.com/coworkinc/extensions) is the source of truth for which plugins exist. **Library** shows the ones this build does not have. Tick one or more plugins and choose an action:

| Action | What it does |
| --- | --- |
| Install | Adds the listed plugins at their latest release, together with what they need. |
| Update | Moves installed plugins to the newest listed release. A rename is an update. |
| Remove | Takes plugins out of the list. Apps with data ask: keep it (default) or delete it after the save succeeded. |
| Turn on / Turn off | At once, no deploy. |

A selection can mix plugins: what an action does not apply to is skipped, and the menu says why.

Before saving, a confirmation lists what will be in the list, what else is needed, what does not fit (Mailflare, SDK or dependency versions, address clashes) and what is skipped. The whole set is judged together, so installing a plugin together with the one it needs works. Install, update and remove are **one save and one deploy**, however many plugins are ticked.

**How a save works.** The screen starts `.github/workflows/plugin-update.yml` in the installation repository (the same `GITHUB_UPDATE_TOKEN`, `GITHUB_UPDATE_REPO`, `GITHUB_UPDATE_REF` and `MAILFLARE_UPDATE_TOKEN` as the update button). The workflow reads its inputs through `env` only, validates ids, repositories and exact versions, checks that each changed plugin's release can be downloaded and is the plugin and version it claims, changes `mailflare.config.json` (every other setting, such as `entry`, stays), then commits and pushes once. The push deploys. The screen shows **Deploying** until the new build is live, and shows a failed run with a link; it never reports a failed run as saved. If someone changed the file after the screen read it, the run stops and nothing is written.

- If the repository does not have the workflow yet, the screen asks you to update Mailflare first (one time).
- Self-hosted, or without the token: the screen shows the file to copy by hand.
- The admin's saved list is final. The background job only adds a plugin that this build has and uses but the file does not name; it never removes or changes an entry, and does nothing while a save is being deployed.
- The plugin list is saved after every read; when GitHub cannot be reached the last good copy is shown and marked as old.

## Upgrade and go back (Admin → System)

Once a day, and on **Check for updates**, Mailflare looks for newer releases (public data; nothing about the installation is sent). A plugin with a `repository` lists its releases with **Fits** or **Does not fit**.

For official plugins it reads one file, `extensions.json` in [`coworkinc/extensions`](https://github.com/coworkinc/extensions), so a check is one request instead of several per plugin. A job there rebuilds the file from the published releases every hour, so a new release can take up to an hour to show. The file holds only the latest release of each plugin; **Show older versions** reads the others from the plugin's repository. A plugin that is not in the file, or every plugin when the file cannot be read, is asked at its own repository. The file also names each plugin, its kind, `description` (short, shown on the card), `author`, icon, `oldNames` and the addresses an app claims, so Admin can offer installs and show address clashes before installing; all of it is treated as untrusted text. A check that fails keeps the last good answer.

The "update available" line on Admin → System follows the same rule: it counts only versions that were published as a GitHub release. Mailflare is compared with the newest release of its repository, and each app or plugin with the newest release of its own `repository`. A version that is only on a branch is not offered, and a repository with no release shows no update.

- **Upgrade**: choose a release. If it needs a newer Mailflare, SDK or plugin, the screen names both sides and offers to update that first, or cancel. Otherwise choosing it is one save through the same workflow as above: it writes the exact version to `mailflare.config.json`, the deploy fetches it and its new migrations run afterwards, while the plugin is on. Without `GITHUB_UPDATE_TOKEN` the screen shows the file to change by hand.
- **Go back**: choose an older release. Migrations only add, so an older release can usually read newer data. If the plugin applied a migration the older release does not know, a warning says so and offers: stay, go back anyway (the newer columns stay and are ignored), restore a backup made on that version, or cancel. There are no undo migrations.
- **Rollback of Mailflare itself**: when the running build is older than the version that last ran a plugin's install step, Admin → System shows a warning and the install step does not run again.

`.github/workflows/deploy-update.yml` keeps `mailflare.config.json` when an installation updates from upstream, so the chosen versions survive.
