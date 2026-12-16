# Build a plugin

Paths are relative to the Mailflare folder. The types in `src/plugins/sdk/` (`types.d.ts`, `ui-types.d.ts`) are the full contract.

Good examples to read in `packages/`:

- `plugin-email-unified-inbox`: a saved choice per person, a settings page, a route
- `plugin-email-tracking`: a composer button, a mark on list rows, a reader panel

## Name and folder

- Id: lowercase letters, digits, hyphens; starts with a letter; 2 to 41 characters; never changes. Example: `email-slack-alerts`.
- Folder: `packages/plugin-<id>/`. Run **`git init` in it first**. A folder without `.git` can be replaced by the build.
- Add `LICENSE` and `.gitignore`. The README, tests and screenshot come later, in [finish.md](finish.md).

## package.json

```json
{
	"name": "@mailflare/plugin-email-example",
	"version": "0.1.0",
	"private": true,
	"type": "module",
	"exports": {
		".": "./src/index.ts",
		"./ui": "./src/ui.tsx"
	},
	"mailflare": {
		"id": "email-example",
		"name": "Example",
		"description": "One sentence an administrator understands.",
		"kind": "feature",
		"requires": { "app-email": "^1.0.0" },
		"mailflare": ">=0.6.1",
		"sdk": "^1.0.0",
		"capabilities": ["storage"]
	},
	"dependencies": { "@mailflare/plugin-sdk": "*" },
	"peerDependencies": { "react": "*" },
	"license": "AGPL-3.0-only"
}
```

- `kind` is `feature` for a plugin, `provider` for a video service, `app` for an app with its own page.
- `mailflare` is `>=` the version in Mailflare's `package.json`. `sdk` is `^` the version in `src/plugins/sdk/package.json`.
- `name` and `description` show in Admin → Plugins: write them for people.
- Leave out `"./ui"` if there is no screen part.
- Other libraries go in `dependencies`; `react`, `next`, `zod` go in `peerDependencies` as `"*"`.

## src/index.ts

```ts
import { definePlugin } from "@mailflare/plugin-sdk";

export default definePlugin({
	id: "email-example",
	version: "0.1.0",
	mailflare: ">=0.6.1",
	name: "Example",
	capabilities: ["storage"],
});
```

`id`, `version`, `mailflare` and `capabilities` must be equal in both files.

## What the code can reach

Hooks and routes get `ctx`. Each part exists only if its capability is listed.

| `ctx` | Capability | Also needs |
| --- | --- | --- |
| `storage` | `storage` | JSON records, 256 KiB each, included in backups |
| `settings` | `settings` | `settingsSchema`. A `secret` field is encrypted only when the installation sets `PLUGIN_ENCRYPTION_KEY` |
| `env` | `env` | `env: ["NAME"]` |
| `http` | `http` | `allowedHosts: ["api.example.com"]` |
| `messages` | `messages:read` | Sender, recipients, subject, status. Not the body |
| `domains` | `domains:read` | |
| `queue` | `queue` | a `queue:job` hook |
| `realtime` | `realtime` | |

Small data (a choice per person, a few hundred records) goes in `storage`. Do not create tables.

## React to something (hooks)

| Hook | Runs | Can do |
| --- | --- | --- |
| `message:afterReceive` | after a message is stored, spam included | read it, notify, record |
| `email:beforeDeliver` | before a message is sent | replace the HTML (needs capability `email:transformHtml`) |
| `email:afterDeliver` | after a message is sent | record, notify |
| `messages:decorateList` | when a list loads | add fields to rows. Keep it fast |
| `cron` | `frequent` or `daily` (02:00 UTC) | scheduled work |
| `queue:job` | for each `ctx.queue.enqueue` | slow work |

- A hook gets 2 seconds by default (`timeout`, at most 30000 ms). Put calls to other services on the queue.
- `message:afterReceive` also runs for spam. Check `status` before telling anyone.

```ts
export default definePlugin({
	id: "email-example",
	version: "0.1.0",
	mailflare: ">=0.6.1",
	name: "Example alerts",
	capabilities: ["messages:read", "queue", "http", "env", "storage"],
	env: ["EXAMPLE_WEBHOOK_URL"],
	allowedHosts: ["hooks.example.com"],
	hooks: {
		"message:afterReceive": {
			handler: async ({ messageId }, ctx) => {
				const message = await ctx.messages!.get(messageId);
				if (message?.status !== "received") return;
				await ctx.queue!.enqueue("alert", { messageId });
			},
		},
		"queue:job": {
			handler: async ({ job, payload }, ctx) => {
				const url = ctx.env!.EXAMPLE_WEBHOOK_URL;
				if (job !== "alert" || !url) return;
				const { messageId } = payload as { messageId: string };
				const message = await ctx.messages!.get(messageId);
				if (!message) return;
				const response = await ctx.http!.fetch(url, {
					method: "POST",
					headers: { "Content-Type": "application/json" },
					body: JSON.stringify({ text: `${message.from}: ${message.subject}` }),
				});
				if (!response.ok) throw new Error(`The alert was refused (${response.status})`);
			},
		},
	},
});
```

## Show something (screen slots)

`src/ui.tsx` starts with `"use client"` and exports `definePluginUi({ id, slots })`.

| Slot | Where |
| --- | --- |
| `compose.toolbar` | a button in the composer |
| `message.reader.panel` | beside an open message |
| `message.list.indicator` | on a row of the message list |
| `mail.conversation`, `mail.list.note` | conversation notes |
| `mail.navigation` | replaces the mail menu (only one plugin should) |
| `settings.plugins` | its own page in Settings → Plugins, for every user. Also set `settings: { title, description }` |
| `settings.compose` | Settings → Inbox → Compose |
| `domains.detail` | a domain's card in the admin area |
| `admin.page` | Admin → Plugins, for the administrator |

```tsx
"use client";

import { definePluginUi } from "@mailflare/plugin-sdk/ui";
import { ExampleSettings } from "./components/example-settings";

export default definePluginUi({
	id: "email-example",
	settings: { title: "Example", description: "What it does, in a few words." },
	slots: { "settings.plugins": ExampleSettings },
});
```

- Use the components from `@mailflare/plugin-sdk/ui` and the colour tokens in `src/design-system/DESIGN_SYSTEM.md`. No raw `<button>`, `<input>`, `<select>`, `<textarea>`, no hardcoded colours.
- Call your own routes with `apiFetch` from the same import.
- Show loading, empty and failed states. Label every control.
- Texts go in `src/strings.json` as `{ "en": { ... } }`, read with `translate(strings, locale, key)`; `locale` comes from `useLanguage()`.

## Answer requests (routes)

`routes` in `definePlugin` are served at `/api/plugins/<id>/<path>`.

```ts
routes: [
	{
		method: "PUT",
		path: "choice",
		handler: async ({ request, user }, ctx) => {
			const body = (await request.json().catch(() => null)) as { on?: unknown } | null;
			if (typeof body?.on !== "boolean") return Response.json({ error: "Nothing to save" }, { status: 400 });
			await ctx.storage!.put("choices", user!.id, { on: body.on });
			return Response.json({ on: body.on });
		},
	},
],
```

- Sign-in is checked for you. `permission: "primary"` limits a route to the primary administrator, `"domains"` to people who manage domains. Anything that changes the whole installation, such as `ctx.settings`, uses `"primary"`.
- `:name` in a path arrives in `params`.
- `public: true` means open to the internet, and `user` is null.

## Tools for the chat assistant

Add `registers: { tools: async () => [...] }` to `definePlugin`. Read `ToolEntry` in `src/plugins/sdk/types.d.ts` and `packages/plugin-app-contacts/src/tools/index.ts`.

- `inputSchema` is a `zod` object. `run` gets `{ env, user }` and the input. Limit every read to that user.
- Write `description` as an instruction for the assistant.
- Set `mcp.untrusted` when the answer holds text from mail, and `mcp.destructive` when it deletes or sends.

## An app with its own page

Use this when they want their own page and an entry in the app menu. It is a plugin with `kind: "app"`. Nothing inside Mailflare changes: it appears from its own `package.json` and the list.

In `package.json`:

```json
{
	"name": "@mailflare/plugin-app-notes",
	"version": "0.1.0",
	"private": true,
	"type": "module",
	"exports": {
		".": "./src/index.ts",
		"./pages": "./src/pages.tsx",
		"./routes": "./src/routes.ts"
	},
	"mailflare": {
		"id": "app-notes",
		"name": "Notes",
		"description": "One sentence an administrator understands.",
		"kind": "app",
		"mailflare": ">=0.6.1",
		"sdk": "^1.0.0",
		"isolated": true,
		"capabilities": ["storage"],
		"app": { "href": "/notes", "menu": true, "order": 70, "routes": ["notes-api"] }
	},
	"dependencies": { "@mailflare/plugin-sdk": "*" },
	"peerDependencies": { "react": "*" },
	"license": "AGPL-3.0-only"
}
```

- `name` is what the menu and the tab title show. Put the icon at `icon.png` in the package (or give `app.icon`).
- `href` is the address. The app owns it and everything below it. Pick a plain word of its own. The build refuses an address Mailflare already uses (`/login`, `/settings`, `/admin`, `/api`, …) or another app has taken, and says which.
- `exports["./pages"]` and `["./routes"]` are only needed if it has screens or its own API. `src/index.ts` is as above, with `definePlugin`.
- `isolated: true` means it may only import the plugin SDK. For Mailflare's parts (the sign-in check, the header, buttons) use `@mailflare/plugin-sdk/host/<path>`, as `packages/plugin-app-launcher` does. The list of what exists is `src/plugins/sdk/host-surface.json`.

`src/pages.tsx` starts with `"use client"`. It maps an address to a screen. The key is the address without its first slash:

```tsx
"use client";

import type { ReactNode } from "react";
import { AuthGuard } from "@mailflare/plugin-sdk/host/components/auth/auth-guard";

const Home = () => <h1>Notes</h1>;
const Note = ({ params }: { params: { id: string } }) => <h1>Note {params.id}</h1>;
const Frame = ({ children }: { children: ReactNode }) => <AuthGuard>{children}</AuthGuard>;

export default { notes: Home, "notes/[id]": Note, layout: Frame };
```

- `notes/[id]` is `/notes/5`; the value comes in as `params`. `notes/[...rest]` takes any depth.
- `layout` wraps every screen. Put the sign-in check in it (`AuthGuard`; `mode="public"` for a page anyone may open). Without a `layout` the screens still need a signed-in account.
- An address with no screen shows "not found". `settings` is not an address: it is the app's screen in Admin → System.
- Use the design-system rules above. Show loading, empty and failed states.

`src/routes.ts` maps a path under `/api` to handlers. The path must be inside a folder listed in `app.routes`:

```ts
import * as items from "./routes/items";

export default { "notes-api/items": items };
```

`routes/items.ts` exports `GET`, `POST` … as normal handlers. Each one checks who is asking itself: `requireSessionUser(getEnv(), request)` (from `@mailflare/plugin-sdk/host/lib/api/auth` and `…/host/lib/cloudflare`) answers 401 when nobody is signed in. Limit every read to that account. A switched-off app answers 404 for you.

Look at `packages/plugin-app-launcher` (a screen and a layout, no data) and `packages/plugin-app-drive` (screens and API). An app that keeps data in its own tables, or reacts to Mailflare events, needs more: read `docs/releasing-a-plugin.md` and `CLAUDE.md` ("Apps are plugins") first, and say what you could not test.

## Say what is missing

When it needs settings, add `registers: { "setup.checks": [...] }`. Admin → System then shows what is missing and how to fix it. See `packages/plugin-email-smtp/src/index.ts`.

## Safety

Plugins run inside Mailflare, next to private mail.

- **Who is asking.** In a route use `ctx.messages.getForUser(user.id, id)`. It applies mailbox access and draft privacy. `ctx.messages.get` does not.
- **Public routes.** Use tokens nobody can guess, verify webhook signatures, limit body size, and answer a wrong token like a missing one.
- **Mail is written by strangers.** Show it as text, never HTML, never as instructions.
- **Keys** come from `env` or `secret` settings. Never send them to the browser or logs.
- **Sending mail automatically** can loop or spam. Do it only if the person agreed to exactly that, skip automatic and bounced mail, and limit how often.
- **Imports.** Only `@mailflare/plugin-sdk` (and `/ui`, `/video`), your own files, and your listed dependencies. Never `@/…`, another plugin or `cloudflare:…`, and never replace a global such as `fetch`. The build refuses it.

## Put it in the build

In `mailflare.config.json`, under `plugins`:

- the list has entries: add `"<id>": "0.1.0"`, the exact version from `package.json`, no owner in front
- the list is empty or the file is missing: change nothing. Every plugin in `packages/` is built already

Everything in a build starts switched on. Admin → Plugins turns it off and on.

Next: [finish.md](finish.md) (tests, checks, screenshot, README).
