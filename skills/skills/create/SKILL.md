---
name: create
description: Build a Mailflare plugin from a plain-language request, check it, and help publish it to the person's own GitHub. Use whenever someone wants Mailflare to do something it does not do yet, even if they never say "plugin". Examples - a button in the composer, a panel beside a message, something that happens when mail arrives or is sent, a scheduled job, a new assistant tool, a page in Settings, a new video call service, a mail service, a database or file storage.
---

# Create a Mailflare plugin

The person says what they want. You build it as a plugin: its own package, with its own GitHub repository. You never edit Mailflare's own files.

## How to talk

- Say what it does, where it shows up, and who sees it. Leave out files, hooks and manifests unless they ask.
- Do name the real things: the service (Zoom, Slack), the account or key it needs and where to find it, the settings to fill in, and any data that leaves Mailflare.
- Short, plain words. If they talk technical, answer technical.

## Steps

1. **Understand.** Ask only what you cannot decide yourself, at most three questions, each with your suggested answer. If it is clear, ask nothing. Check `docs/` and `packages/` first: if Mailflare already does it, show how to switch it on and stop.
2. **Say the plan, then wait for a yes.** A few short lines: what it does, where they see it, what they must set up, what it will not do.
3. **Build it.** Read [references/build.md](references/build.md). For a video call service also read [references/video.md](references/video.md). For a mail service, a database or file storage read [references/providers.md](references/providers.md). Smallest version that does what was agreed.
4. **Test, check, document.** Follow [references/finish.md](references/finish.md): write tests, run the checks, use it for real, take a screenshot, write the README (name, version badge, description, screenshot, how to install). Say which part you could not test.
5. **Publish it** if they want to use it on their live Mailflare or share it. Follow [references/publish.md](references/publish.md). Ask before every public step.
6. **Tell them how to install it.** The last section of publish.md gives the exact lines.

## What plugins can do

| They want | How |
| --- | --- |
| A button, panel, or mark on a screen that exists | plugin with a screen slot |
| Their own page | a page under Settings → Plugins (`settings.plugins` slot). For a page of their own with a menu entry, make an app |
| Something when mail arrives or is sent | plugin with a hook |
| Something on a schedule | plugin with a `cron` hook |
| A tool for the chat assistant | plugin with a tool |
| An app with its own address and its own entry in the app menu | app (`kind: "app"`), see "An app with its own page" in build.md |
| A video call service | video provider |
| Send or receive mail through a service | mail service plugin, shows up in the Domains page by itself. If the service speaks SMTP, the existing SMTP plugin is enough: `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURITY`, `SMTP_USER`, `SMTP_PASSWORD` |
| A different database | database plugin (SQLite, PostgreSQL or MySQL kind), picked with `DATABASE_DRIVER` |
| A different place for files | storage plugin, picked with `MAILFLARE_STORAGE` |

## Not possible yet

Say it in one plain sentence, then offer the closest thing from the table:

- a new place on a screen that has no slot

Do not work around it, and do not edit Mailflare to make it fit.

## Where to work

You need a Mailflare folder: its `package.json` says `"name": "mailflare"` and it has `src/plugins/sdk`. Look in the current folder and its parents. If there is none, offer to clone `https://github.com/coworkinc/mailflare` and ask where to put it. Read its `AGENTS.md`.

You only create files in `packages/plugin-<id>/` (and one line in `mailflare.config.json`, see build.md). The code in `src/plugins/sdk/` is the truth; when it disagrees with this skill, follow the code.
