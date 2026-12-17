---
name: publish
description: List a Mailflare plugin in the public plugin library by opening a pull request on coworkinc/extensions. Use when someone says "publish extension", "publish my plugin", "list my plugin in the library", or wants others to find and install a plugin they built.
---

# Publish a plugin to the library

The library is `extensions.json` in `coworkinc/extensions`. Admin → System → Library reads it. Listing a plugin means a pull request that adds its entry. You do all of it; the person only says yes.

## How to talk

- Short, plain words. Say what you will do, then wait for a yes before each public step.
- Public steps: forking `coworkinc/extensions`, pushing a branch, opening the pull request. Anyone can see them.

## Steps

1. **Find the plugin.** Use the current folder if its `package.json` has a `mailflare` block, else `packages/plugin-*` in the Mailflare folder. If several, ask which.
2. **Check it is released.** `mailflare.repository` is set, the repository is public, and `gh release view v<version> --repo <repository>` works for the `package.json` version. If not, release it first with [../create/references/publish.md](../create/references/publish.md) (ask before each public step), then continue.
3. **Check the entry is new or changed.** Read `extensions.json` from `coworkinc/extensions` (`gh api repos/coworkinc/extensions/contents/extensions.json --jq .content | base64 -d`).
   - Same `id` from another repository: stop and say so; they need another id.
   - Same `id` and repository: this is an update, change only that entry.
   - Same version already listed: nothing to do, say so.
4. **Ask once:** "I will open a pull request on coworkinc/extensions that lists <name> <version>. Anyone can see it. OK?"
5. **Make the entry** from `package.json` and the release. Nothing left out:

```json
{
	"id": "<mailflare.id>",
	"name": "<mailflare.name>",
	"kind": "<app | feature | provider | database>",
	"description": "<mailflare.description, one short sentence>",
	"author": "<mailflare.author, only if set>",
	"icon": "https://raw.githubusercontent.com/<owner>/<repo>/<default branch>/icon.png",
	"content": "<README.md text, trimmed, one JSON string>",
	"repository": "<owner>/<repo>",
	"version": "<version>",
	"publishedAt": "<release publishedAt>",
	"notes": "<release notes>",
	"mailflare": "<mailflare.mailflare range>",
	"sdk": "<mailflare.sdk range>",
	"requires": {}
}
```

   - `icon`: for an app the `app.icon` address if it starts with `https://`, else `icon.png` in the repository if it exists, else `null`.
   - `requires`: copy it; a list of ids becomes an object with `"*"` for each.
   - Add `oldNames` only if the plugin was renamed, and the app address claims (`app`) only for an app, copied as the other app entries show.
   - Take `publishedAt` and `notes` from `gh release view v<version> --repo <repository> --json publishedAt,body`.
6. **Open the pull request.**
   - `gh repo fork coworkinc/extensions --clone` in the scratchpad or a temp folder, never inside the plugin folder. Branch `add-<id>` (update: `update-<id>-<version>`).
   - Put the entry in the `plugins` array, ordered by `id`, tabs for indentation, same layout as the other entries. Do not touch any other entry.
   - Commit `Add <name> <version>` (update: `Update <name> to <version>`), push, `gh pr create --repo coworkinc/extensions`. Description: what it does, repository and release links, what it needs (keys, settings, data that leaves Mailflare).
7. **Report** the pull request link and say a maintainer reviews it; once merged it shows in the Library. Until then they can install it from `mailflare.config.json` (lines in the `create` skill).

## Rules

- Never edit `extensions.json` entries you did not add.
- Never put keys, addresses or personal data in the entry; look in the README text and release notes first.
- The tag, the `package.json` version and the id must match, or the build refuses the plugin.
