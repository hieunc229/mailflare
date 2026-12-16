# Publish and install

A live Mailflare downloads each plugin from GitHub when it is built. A plugin that exists only on this computer never reaches it, so it must be published first.

Ask before each public step, in plain words. For example: "To use this on your live Mailflare, I need to put it in a public GitHub repository under your account. Anyone can see its code. OK?"

Before publishing, look for keys, addresses and personal data in the files and in the git history.

## Publish

1. Repository name: `coworkinc-<id>` on the person's own GitHub account. In `package.json` set `mailflare.repository` to `<owner>/coworkinc-<id>`.
2. Check that `README.md`, `screenshot.png` and `tests/` are in the folder (see [finish.md](finish.md)), and that the version is the same in `package.json` and `src/index.ts`, and has three numbers, such as `1.0.0`.
3. Commit, push, tag that commit `v<version>`, and publish a release for the tag. Administrators see the release notes, so say what the plugin does.

```bash
gh repo create <owner>/coworkinc-<id> --public --source . --push
```

```bash
git tag v1.0.0 && git push origin v1.0.0
```

```bash
gh release create v1.0.0 --title "1.0.0" --notes "What it does, in one or two sentences."
```

The tag, the `package.json` version and the id must match, or the build refuses the plugin.

## Tell them how to install it

Give the person these lines, with the real owner, id and version filled in. Anyone can use them:

1. In the `mailflare.config.json` of the Mailflare that gets built, add this line inside `plugins`:

```json
"<owner>/coworkinc-<id>": "1.0.0"
```

2. Rebuild or redeploy. The build downloads the plugin from GitHub.
3. Set any variables it needs (name them), then check Admin → System for anything missing.
4. It starts switched on. Admin → Plugins turns it off and on.

Notes to include when they apply:

- If `plugins` is empty, every official plugin is built. Adding one line would leave the others out. First add the official ones too: the names and versions are in `DEFAULT_PLUGINS` in `scripts/resolve-plugins-utils.mjs`.
- Pushing to the repository a live site is built from usually changes the site right away. Ask first.
- On the computer where the plugin was built, the folder `packages/plugin-<id>` is a local copy. There, the entry stays `"<id>": "<version>"` without the owner.

## A new version

Raise the version in `package.json` and `src/index.ts`, commit, push, tag `v<new version>`, and publish a release. Admin → System then offers the upgrade.
