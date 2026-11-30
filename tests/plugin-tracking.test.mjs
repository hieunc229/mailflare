import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import test, { after } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";

/* The tracking plugin against a real database, through the same host core uses. */

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const outDir = mkdtempSync(join(root, "tests", ".tmp-plugin-tracking-"));
after(() => rmSync(outDir, { recursive: true, force: true }));

await build({
	stdin: {
		contents: `
			export * as host from "./src/lib/plugins/host.ts";
			export { dispatchPluginRoute } from "./src/lib/plugins/routes.ts";
			export { pluginContext } from "./src/lib/plugins/context.ts";
			export { detectUsage } from "./src/lib/plugins/usage.ts";
			export { pixelFallback } from "./src/lib/plugins/pixel-fallback.ts";
			export { sendPluginOptions } from "./src/lib/plugins/send-options.ts";
			export { default as tracking } from "./packages/plugin-tracking/src/index.ts";
			export * as service from "./packages/plugin-tracking/src/service.ts";
			export { openExternalDatabase } from "./src/db/external.ts";
			export { getDatabaseConfig } from "./src/db/with-database.ts";
			export { applyPendingMigrations } from "./src/lib/migrations/service.ts";
			export { SqliteDatabase } from "./server/runtime/sqlite-database.ts";
			export { getDb } from "./src/db/index.ts";
			export * as schema from "./src/db/schema/index.ts";
		`,
		resolveDir: root,
		sourcefile: "plugin-tracking-entry.ts",
	},
	outfile: join(outDir, "entry.mjs"),
	bundle: true,
	platform: "node",
	format: "esm",
	target: "node22",
	tsconfig: join(root, "tsconfig.json"),
	external: ["better-sqlite3", "drizzle-orm", "drizzle-orm/*", "@electric-sql/pglite", "pg", "postgres", "mysql2", "mysql2/*", "@neondatabase/serverless", "@planetscale/database", "@libsql/client", "bun:sqlite", "cloudflare:*"],
	logLevel: "silent",
	plugins: [{ name: "next-esm", setup(builder) { builder.onResolve({ filter: /^next\/(server|headers)$/ }, (args) => ({ path: `${args.path}.js`, external: true })); } }],
});

for (const dialect of ["sqlite", "postgres"]) {
	test(`read receipts work on ${dialect}`, async (t) => {
		process.env.MAILFLARE_DB_DIALECT = dialect;
		const core = await import(`${pathToFileURL(join(outDir, "entry.mjs")).href}?${dialect}`);
		const database = dialect === "sqlite"
			? new core.SqliteDatabase(join(outDir, "tracking.sqlite"))
			: core.openExternalDatabase(core.getDatabaseConfig({ DATABASE_URL: "pglite://memory" }), true);
		if (dialect === "sqlite") t.after(() => database.db.close());
		await core.applyPendingMigrations(database);
		const env = { DB: database, APP_URL: "https://app.example.net" };
		const db = core.getDb(env);
		const { users, domains, mailboxes, messages, userComposePreferences } = core.schema;
		await db.insert(users).values({ id: "owner", email: "owner@example.com", passwordHash: "x", name: "Owner", role: "admin" });
		await db.insert(users).values({ id: "other", email: "other@example.com", passwordHash: "x", name: "Other" });
		await db.insert(domains).values({ id: "domain", userId: "owner", hostname: "example.com", zoneId: "z" });
		await db.insert(mailboxes).values({ id: "mbx", userId: "owner", domainId: "domain", localPart: "me", type: "shared" });
		const message = (id, direction) => db.insert(messages).values({ id, userId: "owner", mailboxId: "mbx", direction, fromAddr: "me@example.com", toAddr: "x@example.org", subject: "S", status: direction === "outbound" ? "sent" : "received" });
		await message("out", "outbound");
		await message("in", "inbound");
		const ctx = core.pluginContext(env, core.tracking);
		const used = async () => (await core.detectUsage(env, [{ id: "tracking" }])).get("tracking");

		assert.equal((await used()).used, false);
		await db.insert(userComposePreferences).values({ userId: "owner", trackOpensDefault: true });
		assert.match((await used()).reason, /by default/);

		const outgoing = { messageId: "out", from: "Me <me@example.com>", to: "x@example.org", subject: "S", html: "<body>Hi</body>", publicOrigin: undefined };
		assert.equal(await core.host.transformOutgoingHtml(env, { ...outgoing, options: {} }), outgoing.html, "off without the option");
		const html = await core.host.transformOutgoingHtml(env, { ...outgoing, options: core.sendPluginOptions({ trackOpens: true }) });
		const token = /https:\/\/app\.example\.net\/api\/i\/([\w-]+)\.gif/.exec(html)?.[1];
		assert.ok(token, html);
		assert.equal(await core.service.ensureTrackingToken(ctx, "out"), token, "one pixel per message");

		await core.service.setDomainTrackingHost(ctx, "domain", "mail.example.com");
		await core.service.setDomainTrackingHost(ctx, "domain", "pixel.example.com");
		assert.equal(await core.service.getDomainTrackingHost(ctx, "domain"), "pixel.example.com");
		assert.match(await core.host.transformOutgoingHtml(env, { ...outgoing, options: { tracking: { trackOpens: true } } }), /https:\/\/pixel\.example\.com\/api\/i\//);
		await core.service.setDomainTrackingHost(ctx, "domain", null);
		assert.equal(await core.service.getDomainTrackingHost(ctx, "domain"), null);

		const later = new Date(Date.now() + 60_000);
		await core.service.recordOpen(ctx, token, { userAgent: "Mozilla/5.0", asn: 714 }, later);
		assert.equal((await core.service.getMessageTrackingSummary(ctx, "out")).onlyAutomated, true);
		const agent = "Mozilla/5.0 (Windows NT 10.0) Microsoft Outlook 16";
		await core.service.recordOpen(ctx, token, { userAgent: agent, country: "CH", city: "Bern" }, new Date(later.getTime() + 60_000));
		const summary = await core.service.getMessageTrackingSummary(ctx, "out");
		assert.equal(summary.openCount, 1);
		assert.equal(summary.opens.length, 2);
		assert.deepEqual(summary.opens.map((open) => open.automated), [false, true]);
		assert.ok(Math.abs(Date.parse(summary.lastOpenedAt) - later.getTime() - 60_000) < 1500);

		const pixel = await core.dispatchPluginRoute(env, new Request(`https://app.example.net/api/i/${token}.gif`, { headers: { "user-agent": "Thunderbird" } }), "tracking", ["pixel", `${token}.gif`], core.pixelFallback);
		assert.equal(pixel.headers.get("content-type"), "image/gif");
		const unknown = await core.dispatchPluginRoute(env, new Request("https://app.example.net/api/i/probe.gif"), "tracking", ["pixel", "probe.gif"], core.pixelFallback);
		assert.equal(unknown.status, 200);

		const decorated = await core.host.decorateMessageList(env, { userId: "owner", messages: [{ id: "out", direction: "outbound" }, { id: "in", direction: "inbound" }] });
		assert.ok(decorated.get("out").tracking.openCount >= 1);
		assert.equal(decorated.has("in"), false);

		const opens = core.tracking.routes.find((route) => route.path === "messages/:messageId/opens");
		const ask = async (userId, messageId) => opens.handler({ params: { messageId }, user: { id: userId }, request: new Request("https://app.example.net") }, ctx);
		assert.equal((await ask("owner", "out")).status, 200);
		assert.deepEqual(await (await ask("owner", "in")).json(), { tracking: null });
		assert.equal((await ask("other", "out")).status, 404, "no access to the mailbox");

		// Sharing a mailbox is a licensed feature.
		await db.insert(core.schema.licenseSettings).values({ id: "default", instanceId: "test", plan: "team", state: "active" });
		await db.insert(core.schema.mailboxAccess).values({ id: "grant", mailboxId: "mbx", userId: "other", permission: "read_only" });
		assert.equal((await ask("other", "out")).status, 200);
		await db.insert(messages).values({ id: "draft", userId: "owner", mailboxId: "mbx", direction: "outbound", fromAddr: "me@example.com", toAddr: "x@example.org", subject: "S", status: "draft", privateDraft: true });
		assert.equal((await ask("other", "draft")).status, 404, "another user's draft stays private");
	});
}

test("the explicit plugin option wins over the older flag", async () => {
	const core = await import(`${pathToFileURL(join(outDir, "entry.mjs")).href}?options`);
	assert.deepEqual(core.sendPluginOptions({ trackOpens: false, pluginOptions: { tracking: { trackOpens: true } } }), { tracking: { trackOpens: true } });
	assert.deepEqual(core.sendPluginOptions({ pluginOptions: { other: { a: 1 } } }), { other: { a: 1 } });
	assert.deepEqual(core.sendPluginOptions({}), {});
});
