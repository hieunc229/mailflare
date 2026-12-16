---
name: deploy
description: Deploy the person's own Mailflare (on Cloudflare, Docker or Vercel) and install plugins on it, official ones or other people's. Use when someone wants to put Mailflare online, update it, or add a plugin to a Mailflare they run.
---

# Deploy Mailflare and install plugins

The person wants their own Mailflare online, or a plugin added to it. You do the work; they make the choices and enter the secrets.

The docs are the truth. Read them first, from the Mailflare folder or at `https://github.com/coworkinc/mailflare/tree/main/docs`. Do not copy them from memory.

## How to talk

- Plain words. Say what will happen and what it costs, not how it works inside.
- Name the real things: the host, the accounts, the tokens and what each can do.

## Secrets

- Ask for tokens and passwords with a secret input only.
- Never print them, commit them, put them in a file Git tracks, or type them in a command.
- Give each token the fewest permissions. Say what each permission is for.
- The person makes the first admin password themselves, in the browser.

## Deploy

1. **Ask where.** Only if they have not said. Cloudflare is the simplest. Docker runs on their own server. Vercel needs more services.
2. **Read the guide:** `README.md` ("Deploy with an AI agent"), then one of `docs/deploy-cloudflare.md`, `docs/deploy-docker.md`, `docs/deploy-vercel.md`. `docs/deployment.md` covers storage and updates.
3. **Say the plan, then wait for a yes.** What gets created, what they must provide (domain, accounts, tokens), what it may cost, and that it goes live.
4. **Do it** as the guide says. Keep the names the guide says to keep. Do not run database migrations by hand: the `/setup` page does it.
5. **Hand over.** Give the address and what is left. They open `/setup`, make the admin account and add their domain. Then use the `manage` skill if they want help with the rest.

If a step fails, read the guide's troubleshooting section and `docs/troubleshooting.md`. Say what failed in plain words.

## Update

Follow "Updating Mailflare" in `docs/deployment.md` (Cloudflare, Vercel) or "Update" in `docs/deploy-docker.md`. Back up first. Ask before updating a live site.

## Install a plugin

Plugins are downloaded from GitHub when Mailflare is built. Which line to add depends on whose plugin it is. Details: `docs/apps-and-plugins.md` and `docs/releasing-a-plugin.md`.

1. **Official plugin.** Admin → Plugins → install, or the `manage_plugins` tool of the `manage` skill. It takes effect after a rebuild.
2. **Someone else's plugin.** In `mailflare.config.json`, add one line inside `plugins`: `"<owner>/coworkinc-<id>": "<version>"`. Exact version, no ranges. Then rebuild or redeploy (Cloudflare, Vercel: push to the repository; Docker: build the image again).

Before adding someone else's plugin:

- Tell the person it runs inside their Mailflare, next to their mail, and show what it asks for (`capabilities`, `requires` in its `package.json`). Let them decide.
- Check that the release tag, the version and the id match.
- If `plugins` is empty, every official plugin is built. One new line would drop the rest, so add the official ones first (`DEFAULT_PLUGINS` in `scripts/resolve-plugins-utils.mjs`).
- The Docker prebuilt image has only the official plugins. Others need a build from source.

Ask before pushing: pushing usually changes the live site right away.
