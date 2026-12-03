import { publicFetch } from "@/lib/security/public-fetch";
import { assertResolvesPublic, isPublicHttpsUrl } from "@/lib/security/public-url";
import type { McpConnection, McpServerInput, McpTool } from "./types";

/** A small MCP client over Streamable HTTP: enough to list a server's tools and call one. */
const PROTOCOL_VERSION = "2025-06-18";
const TIMEOUT_MS = 60_000;
const MAX_RESPONSE_CHARS = 4_000_000;
/** What a tool result may hold before it is cut, so one answer cannot fill the model's context. */
export const MAX_RESULT_CHARS = 30_000;
const MAX_TOOL_PAGES = 5;

export const MCP_URL_MESSAGE = "The MCP server address must use https:// and point at a public host";

type RpcMessage = { id?: unknown; result?: unknown; error?: { message?: string } };

class SessionExpired extends Error {}

function authHeaders(server: McpServerInput): Record<string, string> {
	const secret = server.secret?.trim() ?? "";
	if (server.auth === "none" || !secret) return {};
	if (server.auth === "bearer") return { Authorization: `Bearer ${secret.replace(/^bearer\s+/i, "")}` };
	return { [server.headerName || "X-API-Key"]: secret };
}

const hideSecret = (server: McpServerInput, text: string) => (server.secret && server.secret.length >= 4 ? text.split(server.secret).join("••••••") : text);

/** The first characters of a body, without reading the rest. */
async function readStart(response: Response, limit: number): Promise<string> {
	const reader = response.body?.getReader();
	if (!reader) return "";
	try {
		const { value } = await reader.read();
		return new TextDecoder().decode(value?.slice(0, limit)).trim();
	} catch {
		return "";
	} finally {
		void reader.cancel().catch(() => {});
	}
}

/** The reply to request `id`, from a JSON body or an event stream, which is dropped once the reply arrives. */
async function readReply(response: Response, id: number): Promise<RpcMessage> {
	const stream = response.headers.get("content-type")?.includes("text/event-stream");
	const reader = response.body?.getReader();
	if (!reader) throw new Error("The MCP server sent an empty reply");
	const decoder = new TextDecoder();
	/** The matching message of one payload, which may be a single object or a batch. */
	const match = (payload: string) => [JSON.parse(payload) as RpcMessage | RpcMessage[]].flat().find((message) => message.id === id);
	let text = "";
	let received = 0;
	try {
		for (;;) {
			const { done, value } = await reader.read();
			const chunk = done ? decoder.decode() : decoder.decode(value, { stream: true });
			received += chunk.length;
			if (received > MAX_RESPONSE_CHARS) throw new Error("The MCP server's reply is too large");
			text += chunk;
			if (stream) {
				const events = text.replace(/\r\n/g, "\n").split("\n\n");
				text = done ? "" : events.pop() ?? "";
				for (const event of events) {
					const data = event.split("\n").filter((line) => line.startsWith("data:")).map((line) => line.slice(5).trimStart()).join("\n");
					const found = data ? match(data) : undefined;
					if (found) return found;
				}
			}
			if (done) break;
		}
		const found = stream ? undefined : match(text);
		if (!found) throw new Error("The MCP server sent no answer to the request");
		return found;
	} finally {
		void reader.cancel().catch(() => {});
	}
}

function toolResultText(result: Record<string, unknown>): string {
	type Part = { type?: string; text?: string; resource?: { text?: string } };
	const parts = (Array.isArray(result.content) ? result.content as Part[] : []).map((part) => {
		if (part?.type === "text") return part.text ?? "";
		if (part?.type === "resource" && typeof part.resource?.text === "string") return part.resource.text;
		return `[${part?.type ?? "unknown"} content not shown]`;
	});
	return parts.join("\n") || (result.structuredContent ? JSON.stringify(result.structuredContent) : "");
}

/**
 * A connection to one server. The session starts with the first request, is reused by later ones and is started
 * again once if the server has forgotten it.
 */
export function openMcpConnection(server: McpServerInput): McpConnection {
	let sessionId: string | null = null;
	let version: string | null = null;
	let ready: Promise<void> | null = null;
	let nextId = 0;

	async function post(message: Record<string, unknown>, signal: AbortSignal) {
		const response = await publicFetch(server.url, {
			method: "POST",
			// A redirect could carry the secret to another host.
			redirect: "manual",
			signal,
			headers: {
				...authHeaders(server),
				"Content-Type": "application/json",
				Accept: "application/json, text/event-stream",
				...(sessionId ? { "Mcp-Session-Id": sessionId } : {}),
				...(version ? { "MCP-Protocol-Version": version } : {}),
			},
			body: JSON.stringify({ jsonrpc: "2.0", ...message }),
		});
		if (!response.ok) {
			if (response.status === 404 && sessionId && version) {
				void response.body?.cancel().catch(() => {});
				throw new SessionExpired("The MCP server keeps ending the session");
			}
			const detail = hideSecret(server, await readStart(response, 300));
			if (response.status === 401 || response.status === 403) throw new Error(`The MCP server rejected the credentials (status ${response.status})`);
			if (response.status === 0 || (response.status >= 300 && response.status < 400)) throw new Error("The MCP server redirected the request. Use its final address; credentials are never sent to a redirect.");
			throw new Error(`The MCP server answered with status ${response.status}${detail ? `: ${detail}` : ""}`);
		}
		sessionId = response.headers.get("mcp-session-id") ?? sessionId;
		return response;
	}

	async function exchange(method: string, params: Record<string, unknown>, signal: AbortSignal): Promise<Record<string, unknown>> {
		const id = ++nextId;
		const reply = await readReply(await post({ id, method, params }, signal), id);
		if (reply.error) throw new Error(`MCP server error: ${hideSecret(server, String(reply.error.message ?? "unknown")).slice(0, 500)}`);
		return (reply.result ?? {}) as Record<string, unknown>;
	}

	async function start() {
		if (!isPublicHttpsUrl(server.url)) throw new Error(MCP_URL_MESSAGE);
		await assertResolvesPublic(new URL(server.url).hostname).catch(() => { throw new Error(MCP_URL_MESSAGE); });
		const signal = AbortSignal.timeout(TIMEOUT_MS);
		const initialized = await exchange("initialize", { protocolVersion: PROTOCOL_VERSION, capabilities: {}, clientInfo: { name: "mailflare", version: "1" } }, signal);
		version = typeof initialized.protocolVersion === "string" ? initialized.protocolVersion : PROTOCOL_VERSION;
		const accepted = await post({ method: "notifications/initialized" }, signal);
		void accepted.body?.cancel().catch(() => {});
	}

	const reset = () => { ready = null; sessionId = null; version = null; };

	async function request(method: string, params: Record<string, unknown>): Promise<Record<string, unknown>> {
		for (let attempt = 0; ; attempt++) {
			try {
				// A failed start is not remembered, so the next call tries again.
				ready ??= start().catch((error: unknown) => { reset(); throw error; });
				await ready;
				return await exchange(method, params, AbortSignal.timeout(TIMEOUT_MS));
			} catch (error) {
				if (!(error instanceof SessionExpired) || attempt > 0) throw error;
				reset();
			}
		}
	}

	return {
		async listTools() {
			const tools: McpTool[] = [];
			let cursor: string | undefined;
			for (let page = 0; page < MAX_TOOL_PAGES; page++) {
				const result = await request("tools/list", cursor ? { cursor } : {});
				for (const tool of Array.isArray(result.tools) ? result.tools as Record<string, unknown>[] : []) {
					if (typeof tool?.name !== "string") continue;
					const annotations = tool.annotations as { readOnlyHint?: unknown } | undefined;
					tools.push({ name: tool.name, description: String(tool.description ?? "").slice(0, 600), inputSchema: tool.inputSchema ?? {}, readOnly: annotations?.readOnlyHint === true });
				}
				cursor = typeof result.nextCursor === "string" ? result.nextCursor : undefined;
				if (!cursor) break;
			}
			return tools;
		},
		/** The tool's reply as text, with the server's own secret removed should it echo it. */
		async callTool(name: string, args: Record<string, unknown>) {
			const result = await request("tools/call", { name, arguments: args });
			let text = hideSecret(server, toolResultText(result));
			if (text.length > MAX_RESULT_CHARS) text = `${text.slice(0, MAX_RESULT_CHARS)}\n… [truncated]`;
			return { text, isError: result.isError === true };
		},
	};
}
