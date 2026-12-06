import { and, asc, eq } from "drizzle-orm";
import { getDb } from "@/db";
import { mcpCredentials } from "@/db/schema";
import { isMissingTableError } from "@/lib/database-errors";
import { newId } from "@/lib/ids";
import { isPublicHttpsUrl } from "@/lib/security/public-url";
import { MCP_URL_MESSAGE } from "./client";
import { decryptMcpSecret, encryptMcpSecret, isMcpEncryptionAvailable } from "./secrets";
import type { McpCredentialList, McpServer, McpServerInput, McpTemporaryServer } from "./types";

const MAX_SAVED_SERVERS = 20;

/** Saving would store the token readable in the database, and the user has not accepted that yet. */
export class McpPlaintextSecretError extends Error {
	constructor() { super("Saving this credential would store the token without encryption"); }
}

type Row = typeof mcpCredentials.$inferSelect;

const secretContext = (userId: string, id: string, url: string) => `${userId}|${id}|${url}`;

function allowedTools(row: Row): string[] {
	try {
		const value: unknown = JSON.parse(row.allowedTools || "[]");
		return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
	} catch { return []; }
}

/** Empty before the migration is applied, so the rest of the assistant keeps working. */
async function savedRows(env: CloudflareEnv, userId: string): Promise<Row[]> {
	try {
		return await getDb(env).select().from(mcpCredentials).where(eq(mcpCredentials.userId, userId)).orderBy(asc(mcpCredentials.createdAt));
	} catch (error) {
		if (isMissingTableError(error)) return [];
		throw error;
	}
}

export async function listMcpCredentials(env: CloudflareEnv, userId: string): Promise<McpCredentialList> {
	const rows = await savedRows(env, userId);
	return {
		encryptionAvailable: isMcpEncryptionAvailable(env),
		servers: rows.map((row) => ({ id: row.id, name: row.name, url: row.url, auth: row.auth, headerName: row.headerName, encrypted: row.encrypted, hasSecret: !!row.secret, allowedTools: allowedTools(row), createdAt: row.createdAt.toISOString() })),
	};
}

function uniqueName(name: string, taken: string[]): string {
	const used = new Set(taken.map((item) => item.toLowerCase()));
	let candidate = name;
	for (let n = 2; used.has(candidate.toLowerCase()); n++) candidate = `${name} ${n}`;
	return candidate;
}

/**
 * The details to use for a saved server being tested. An empty secret keeps the stored one, but only while the
 * address is unchanged, so a stored token is never sent somewhere new.
 */
export async function withStoredMcpSecret(env: CloudflareEnv, userId: string, id: string | undefined, input: McpServerInput): Promise<McpServerInput> {
	if (!id || input.auth === "none" || input.secret?.trim()) return input;
	const server = (await listUsableMcpServers(env, userId)).find((item) => item.id === id);
	if (!server || server.url !== input.url) throw new Error("Enter the token again for this address");
	return { ...input, secret: (await resolveMcpSecret(env, userId, server)).secret };
}

/**
 * Saves a new server, or replaces the one with `editingId`. Without it, a server already saved at the same
 * address is the one replaced.
 */
export async function saveMcpCredential(env: CloudflareEnv, userId: string, input: McpServerInput, allowPlaintext: boolean, editingId?: string): Promise<string> {
	if (!isPublicHttpsUrl(input.url)) throw new Error(MCP_URL_MESSAGE);
	const db = getDb(env);
	const rows = await db.select().from(mcpCredentials).where(eq(mcpCredentials.userId, userId));
	const existing = rows.find((row) => (editingId ? row.id === editingId : row.url === input.url));
	if (editingId && !existing) throw new Error("This MCP server was removed");
	if (editingId && rows.some((row) => row.id !== editingId && row.url === input.url)) throw new Error("Another saved server already uses this address");
	// Left empty while editing: keep the stored token, in its stored form.
	const keep = !!editingId && !!existing?.secret && input.auth !== "none" && !input.secret?.trim();
	if (keep && existing!.url !== input.url) throw new Error("Enter the token again for the new address");
	if (!existing && rows.length >= MAX_SAVED_SERVERS) throw new Error(`You can save up to ${MAX_SAVED_SERVERS} MCP servers`);
	const id = existing?.id ?? newId("mcp");
	const secret = input.auth === "none" ? null : input.secret?.trim() || null;
	const encrypted = !!secret && isMcpEncryptionAvailable(env);
	if (secret && !encrypted && !allowPlaintext) throw new McpPlaintextSecretError();
	if (input.auth !== "none" && !secret && !keep) throw new Error("Enter the token or key");
	const values = {
		name: uniqueName(input.name.trim(), rows.filter((row) => row.id !== id).map((row) => row.name)),
		url: input.url,
		auth: input.auth,
		headerName: input.auth === "header" ? input.headerName || "X-API-Key" : null,
		secret: secret && encrypted ? await encryptMcpSecret(env, secret, secretContext(userId, id, input.url)) : secret,
		encrypted,
		// Approvals belong to the address they were given for.
		allowedTools: existing && existing.url === input.url ? existing.allowedTools : null,
	};
	const { secret: _secret, encrypted: _encrypted, ...details } = values;
	if (existing) await db.update(mcpCredentials).set(keep ? details : values).where(eq(mcpCredentials.id, id));
	else await db.insert(mcpCredentials).values({ id, userId, ...values });
	return id;
}

export async function deleteMcpCredential(env: CloudflareEnv, userId: string, id: string): Promise<void> {
	await getDb(env).delete(mcpCredentials).where(and(eq(mcpCredentials.id, id), eq(mcpCredentials.userId, userId)));
}

export async function setMcpAllowedTools(env: CloudflareEnv, userId: string, id: string, tools: string[]): Promise<void> {
	await getDb(env).update(mcpCredentials).set({ allowedTools: JSON.stringify(tools) }).where(and(eq(mcpCredentials.id, id), eq(mcpCredentials.userId, userId)));
}

/**
 * The servers the assistant may use: the user's saved ones, then those pasted into this chat. Secrets are only
 * decrypted by `resolveMcpSecret`, for the one server being called.
 */
export async function listUsableMcpServers(env: CloudflareEnv, userId: string, temporary: McpTemporaryServer[] = []): Promise<McpServer[]> {
	const saved: McpServer[] = (await savedRows(env, userId)).map((row) => ({ id: row.id, name: row.name, url: row.url, auth: row.auth, headerName: row.headerName, secret: null, saved: true, allowedTools: allowedTools(row) }));
	const extra = temporary.filter((item) => !saved.some((server) => server.url === item.url));
	const servers = [...saved];
	// Names are how the model picks a server, so no two may share one.
	for (const item of extra) servers.push({ ...item, name: uniqueName(item.name, servers.map((server) => server.name)), saved: false, allowedTools: [] });
	return servers;
}

export async function resolveMcpSecret(env: CloudflareEnv, userId: string, server: McpServer): Promise<McpServer> {
	if (!server.saved) return server;
	const [row] = await getDb(env).select().from(mcpCredentials).where(and(eq(mcpCredentials.id, server.id), eq(mcpCredentials.userId, userId))).limit(1);
	if (!row) throw new Error("This MCP server was removed");
	const secret = row.secret && row.encrypted ? await decryptMcpSecret(env, row.secret, secretContext(userId, row.id, row.url)) : row.secret;
	return { ...server, url: row.url, auth: row.auth, headerName: row.headerName, secret };
}
