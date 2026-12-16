# Test, verify, screenshot, README

Run all of this from the Mailflare folder. A plugin is not finished until the tests pass, you have used it, and the README has a screenshot.

## 1. Tests

Tests are `node:test` files in the package's `tests/`. Put logic you want to test in plain files next to `index.ts` (for example `src/rules.ts`) so a test can import it without the rest of Mailflare.

Test what can go wrong, not the wiring:

- the plugin is declared with the right id, version and capabilities
- each rule or calculation, including odd inputs
- each hook and route, with a fake `ctx` (storage, settings, `http`, `queue` as plain objects that record calls)
- the case that matters most when the service is down or the input is wrong

```js
import assert from "node:assert/strict";
import test from "node:test";
import { bundle } from "../../../tests/helpers/plugin-bundle.mjs";

const { plugin } = await bundle("email-example", `
	export { default as plugin } from "./packages/plugin-email-example/src/index.ts";
`);

test("is declared", () => {
	assert.equal(plugin.id, "email-example");
	assert.deepEqual(plugin.capabilities, ["storage"]);
});

test("a hook skips spam", async () => {
	const queued = [];
	const ctx = {
		messages: { get: async () => ({ id: "m1", status: "spam", from: "a@b.c", subject: "Hi" }) },
		queue: { enqueue: async (job, payload) => queued.push([job, payload]) },
	};
	await plugin.hooks["message:afterReceive"].handler({ messageId: "m1", mailboxId: "b1" }, ctx);
	assert.deepEqual(queued, []);
});
```

- `bundle(name, source)` compiles the TypeScript for the test. Real examples: `packages/plugin-calls-jitsi/tests/`, `packages/plugin-email-smtp/tests/`.
- Tests must not need a database or the network.
- For a video provider, test `ensureRoom` with a fake `host.fetch`: the same `requestId` gives the same room, and a refused request throws.

## 2. Verify

In order; fix each before the next:

```bash
npm run db:bundle
```

```bash
npx tsc --noEmit
```

```bash
npm run lint
```

```bash
node --test packages/plugin-<id>/tests/*.test.mjs
```

- `db:bundle` applies the build rules. Your id must appear under "Plugins in this build". Report errors in files you did not touch; do not fix them.
- Then `npm run dev` (restart after changing `package.json` or `mailflare.config.json`) and use it the way the person would: open the screen, press the button, send the message.
- Say which part you could not try (a key you do not have, a service you cannot reach).

## 3. Screenshot

Take one real screenshot of the plugin working, from the running app.

- Use a browser or screenshot tool if you have one. If you have none, ask the person to take it and save it.
- Show the plugin itself: its page in Settings → Plugins, its button in the composer, its panel beside a message, or its entry in Admin → Plugins. For a plugin with no screen, show where its effect appears (for example the message it posted).
- Use made-up data only. No real mail, addresses, names, keys or tokens in the picture.
- Save it as `screenshot.png` in the package folder, at most about 1200 px wide.
- Never invent or edit a picture to look like it works. If you cannot take one, say so.

## 4. README

`README.md` in the package folder, with at least these five things, in this order:

1. **Name** as the title
2. **Version badge**
3. **Description**: one or two plain sentences
4. **Screenshot**
5. **How to install it**, with the settings it needs

Template. Fill in the owner (ask the person for their GitHub name, or read it with `gh api user --jq .login`), the id and the real version:

````markdown
# Example alerts

[![Version](https://img.shields.io/github/v/release/<owner>/coworkinc-<id>)](https://github.com/<owner>/coworkinc-<id>/releases)

Posts the sender and subject of each new message to your chat channel. A plugin for [Mailflare](https://github.com/coworkinc/mailflare).

![Example alerts](screenshot.png)

## Install

1. In your Mailflare's `mailflare.config.json`, add this line inside `plugins`:

   ```json
   "<owner>/coworkinc-<id>": "<version>"
   ```

2. Rebuild or redeploy Mailflare. The build downloads the plugin.
3. Set what it needs (table below), then check Admin → System for anything missing.

| Setting | What it is |
| --- | --- |
| `EXAMPLE_WEBHOOK_URL` | Where alerts go. Find it in your chat tool under Integrations |

If `plugins` is empty in that file, every official plugin is built. Add the official ones first, or the new line would leave them out.
````

Add what it does not do, if people might expect it. Keep it short.

## 5. Done

Before publishing, the package folder holds `package.json`, `src/`, `tests/`, `README.md`, `screenshot.png`, `LICENSE`, `.gitignore`. Then follow [publish.md](publish.md). Each release raises the version in `package.json` and `src/index.ts`; the badge follows the release by itself.
