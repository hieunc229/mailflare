import { eq } from "drizzle-orm";
import type { PluginContext, PluginDefinition, PluginMessage, PluginStatement } from "@mailflare/plugin-sdk";
import { getDb } from "@/db";
import { domains, messages, users } from "@/db/schema";
import { recordSuppression } from "@/lib/deliverability/suppression";
import { getDomainForUser } from "@/lib/domains/service";
import { isOthersDraft } from "@/lib/email/draft-access";
import { getLicenseStatus } from "@/lib/licenses/service";
import { getMailboxAccessLevel } from "@/lib/mailboxes/access";
import { assertOwnTables, createPluginContext, restrictedFetch, type ServiceFactories } from "./context-utils";
import { createPluginSettings } from "./settings";
import { createPluginStorage } from "./storage";
import { migrationDialect } from "./dialect";

// Kept before any plugin code runs, so a plugin that patches the global cannot widen its own access.
const nativeFetch: typeof fetch = globalThis.fetch.bind(globalThis);

const MESSAGE_COLUMNS = {
	id: messages.id,
	mailboxId: messages.mailboxId,
	direction: messages.direction,
	from: messages.fromAddr,
	to: messages.toAddr,
	subject: messages.subject,
	status: messages.status,
	userId: messages.userId,
	privateDraft: messages.privateDraft,
};

async function readMessage(env: CloudflareEnv, messageId: string) {
	const [row] = await getDb(env).select(MESSAGE_COLUMNS).from(messages).where(eq(messages.id, messageId)).limit(1);
	return row ?? null;
}

function toPluginMessage(row: NonNullable<Awaited<ReturnType<typeof readMessage>>>): PluginMessage {
	return Object.freeze({ id: row.id, mailboxId: row.mailboxId, direction: row.direction, from: row.from, to: row.to, subject: row.subject ?? "", status: row.status });
}

function statement(env: CloudflareEnv, sql: string, values: unknown[]): PluginStatement {
	const prepared = () => (values.length ? env.DB.prepare(sql).bind(...values) : env.DB.prepare(sql));
	return {
		bind: (...next) => statement(env, sql, next),
		run: async () => ({ changes: (await prepared().run()).meta?.changes ?? 0 }),
		first: async <T,>() => ((await prepared().first()) as T | null) ?? null,
		all: async <T,>() => (await prepared().all()).results as T[],
	};
}

function factories(env: CloudflareEnv): ServiceFactories {
	const domain = (row: { id: string; hostname: string } | null | undefined) => (row ? Object.freeze({ id: row.id, hostname: row.hostname }) : null);
	return {
		storage: (plugin) => createPluginStorage(env, plugin.id),
		db: (plugin) => ({
			dialect: migrationDialect(env.DB),
			prepare: (sql: string) => {
				assertOwnTables(sql, plugin.tables ?? []);
				return statement(env, sql, []);
			},
		}),
		settings: (plugin) => createPluginSettings(env, plugin),
		env: (plugin) => Object.freeze(Object.fromEntries((plugin.env ?? []).map((name) => {
			const value = (env as unknown as Record<string, unknown>)[name];
			return [name, typeof value === "string" ? value : undefined];
		}))),
		http: (plugin) => ({ fetch: restrictedFetch(plugin.allowedHosts ?? [], nativeFetch) }),
		messages: () => ({
			get: async (messageId) => {
				const row = await readMessage(env, messageId);
				return row ? toPluginMessage(row) : null;
			},
			getForUser: async (userId, messageId) => {
				const row = await readMessage(env, messageId);
				if (!row?.mailboxId || isOthersDraft(row, userId)) return null;
				const db = getDb(env);
				const [user] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
				if (!user) return null;
				const access = await getMailboxAccessLevel(db, user, row.mailboxId);
				return access?.canRead ? toPluginMessage(row) : null;
			},
		}),
		domains: () => ({
			get: async (id) => domain((await getDb(env).select({ id: domains.id, hostname: domains.hostname }).from(domains).where(eq(domains.id, id)).limit(1))[0]),
			getByHostname: async (hostname) => domain((await getDb(env).select({ id: domains.id, hostname: domains.hostname }).from(domains).where(eq(domains.hostname, hostname.toLowerCase())).limit(1))[0]),
			getForUser: async (userId, id) => domain(await getDomainForUser(env, userId, id)),
		}),
		suppressions: (plugin) => ({
			// A plugin cannot pose as an admin; its entries are signed-provider-level evidence.
			record: (entry) => recordSuppression(env, { domainId: entry.domainId, email: entry.email, reason: entry.reason as never, source: plugin.id as never, detail: entry.detail }),
		}),
		license: () => ({
			read: async () => {
				const status = await getLicenseStatus(env);
				return Object.freeze({ licensed: status.active, plan: status.plan, features: Object.freeze([...status.features]) });
			},
		}),
		realtime: (plugin) => ({
			notify: async (userId, event) => {
				if (!env.REALTIME) return;
				await env.REALTIME.getByName(userId).fetch("https://mailflare-realtime/notify", {
					method: "POST",
					headers: { "Content-Type": "application/json" },
					body: JSON.stringify({ type: "plugin", pluginId: plugin.id, event }),
				});
			},
		}),
		queue: (plugin) => ({
			enqueue: async (job, payload, options) => {
				await env.OUTBOUND_QUEUE.send({ kind: "plugin.job", pluginId: plugin.id, job, payload }, options);
			},
		}),
	};
}

export function pluginContext(env: CloudflareEnv, plugin: PluginDefinition): PluginContext {
	return createPluginContext(plugin, factories(env));
}
