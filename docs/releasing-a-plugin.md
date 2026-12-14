# Releasing a plugin

Every plugin and app lives in its own git repository and is installed at an exact release. This page is for plugin authors and administrators.

The official ones are `coworkinc/plugin-<id>` (for example `coworkinc/plugin-app-booking`). The plugin SDK is part of Mailflare itself, in `src/plugins/sdk`.

## What a plugin repository holds

The repository root is the plugin package: `package.json`, `src/`, and for an app that owns tables, `migrations/{sqlite,pg,mysql}/`. The `mailflare` block of `package.json` is the manifest:

| Field | Meaning |
| --- | --- |
| `id`, `name`, `kind` | Identity. `kind` is `app`, `feature`, `provider` or `database` |
| `repository` | `owner/repository` where releases are published. Needed for Admin → System to offer upgrades |
| `mailflare` | Range of Mailflare versions it works with, for example `>=0.5.0` |
| `sdk` | Range of the plugin SDK it works with, for example `^1.0.0` |
| `requires`, `uses` | Other plugins, as id to version range. `requires` is hard, `uses` is a soft link |
| `tables`, `files` | Apps only: owned tables, and the columns that hold object-storage keys (so a backup can list them) |
| `isolated` | Apps only: the resolver refuses any import of core code (`@/…`) |

An app never imports another app. It talks to others through services (`getService(env, "calendar.v1")`, null when absent) or register entries.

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
- An empty list (`{}`) or no file builds every official plugin, each at the default version of this Mailflare release.

The build runs `node scripts/fetch-plugins.mjs`, which downloads every official and listed plugin: it clones tag `v<version>` into `packages/plugin-<id>` (gitignored). A folder whose `package.json` already has that version (and repository) is left as it is, a folder with `.git` is never touched, and nothing else is deleted. If the source cannot be reached or the release is not there, the build stops.

All official plugins are downloaded, including ones your list leaves out; the list picks which are built. `npm run db:bundle` does the download, and the dev, build and test commands run it first.

## Change a plugin

Clone its repository into `packages/plugin-<id>`. A folder with `.git` is used as it is, so the list must name that plugin without an owner and at the checkout's version; another version stops the build with both versions named. Commit and publish the release from that folder.

### Docker

`docker build` downloads the listed plugins itself, so the list file is all you change. The image build installs `git`, downloads the plugins into `packages/`, installs whatever they need, and ships `packages/` in the final image. `packages/` on your computer is not copied into the image (`.dockerignore`): the image always follows the list, so local changes to a plugin are not in it. If a build cannot reach GitHub, point it at a mirror that holds `<owner>/<repository>.git`:

```bash
docker build --build-arg MAILFLARE_PLUGIN_REPOSITORY_BASE=https://git.example.com .
```

## Upgrade and go back (Admin → System)

Once a day, and on **Check for updates**, Mailflare looks for newer releases (public data; nothing about the installation is sent). A plugin with a `repository` lists its releases with **Fits** or **Does not fit**.

For official plugins it reads one file, `plugins.json` in [`coworkinc/plugins`](https://github.com/coworkinc/plugins), so a check is one request instead of several per plugin. A job there rebuilds the file from the published releases every hour, so a new release can take up to an hour to show. The file holds only the latest release of each plugin; **Show older versions** reads the others from the plugin's repository. A plugin that is not in the file, or every plugin when the file cannot be read, is asked at its own repository. A check that fails keeps the last good answer.

The "update available" line on Admin → System follows the same rule: it counts only versions that were published as a GitHub release. Mailflare is compared with the newest release of its repository, and each app or plugin with the newest release of its own `repository`. A version that is only on a branch is not offered, and a repository with no release shows no update.

- **Upgrade**: choose a release. If it needs a newer Mailflare, SDK or plugin, the screen names both sides and offers to update that first, or cancel. Otherwise choosing it writes the exact version to `mailflare.config.json`; the next build fetches it and its new migrations run after the deploy, while the plugin is on. Without `GITHUB_UPDATE_TOKEN` the screen shows the entry to add by hand.
- **Go back**: choose an older release. Migrations only add, so an older release can usually read newer data. If the plugin applied a migration the older release does not know, a warning says so and offers: stay, go back anyway (the newer columns stay and are ignored), restore a backup made on that version, or cancel. There are no undo migrations.
- **Rollback of Mailflare itself**: when the running build is older than the version that last ran a plugin's install step, Admin → System shows a warning and the install step does not run again.

`.github/workflows/deploy-update.yml` keeps `mailflare.config.json` when an installation updates from upstream, so the chosen versions survive.
