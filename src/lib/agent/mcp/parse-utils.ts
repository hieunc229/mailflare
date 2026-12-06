import type { McpAuth, McpServerInput } from "./types";

/**
 * Finds MCP server details in text pasted into the chat, so the secret can be taken out before the text reaches
 * the AI provider or the chat history. Understands `mcpServers` JSON, a bare `{url, headers}` object, `Key: value`
 * lines and a sentence naming an address and a token. Used by both the browser and the server.
 */
export const HIDDEN_SECRET = "••••••";

type ParsedMcpText = { servers: McpServerInput[]; redacted: string; rest: string };
/** Servers found in the text, and what is left once their details are taken out. */
type Found = { servers: McpServerInput[]; rest: string };

/** Prefixed keys with digits (`sk_live_…`), `Bearer` values and long mixed-case runs of letters and digits. */
const SECRET_SHAPES = [
	/\b[A-Za-z]{2,8}_(?=[A-Za-z0-9_-]*\d)[A-Za-z0-9][A-Za-z0-9_-]{15,}\b/g,
	/(?<=Bearer )[A-Za-z0-9._~+/=-]{12,}/g,
	/\b(?=[A-Za-z0-9_-]*\d)(?=[A-Za-z0-9_-]*[a-z])(?=[A-Za-z0-9_-]*[A-Z])[A-Za-z0-9_-]{32,}\b/g,
];

/** Mailflare's own ids look like prefixed keys and are mentioned in prompts, so they never count. */
const OWN_ID = /^(?:msg|thr|mbx|att|conv|chat|evt|dom|drv|fld|rule|usr|job|imp|mcp)_/;
const URL_PATTERN = /https?:\/\/[^\s,;)"'`>]+/gi;

/** Links often carry long ids, so they are not searched. */
function secretsIn(text: string): string[] {
	const plain = text.replace(URL_PATTERN, " ");
	return SECRET_SHAPES.flatMap((shape) => plain.match(shape) ?? []).filter((match) => !OWN_ID.test(match));
}

export function looksLikeSecret(text: string): boolean {
	return secretsIn(text).length > 0;
}

/** The text with anything shaped like a secret hidden. */
export function hideSecrets(text: string): string {
	return secretsIn(text).reduce((result, secret) => result.split(secret).join(HIDDEN_SECRET), text);
}

export function normalizeMcpUrl(value: string): string {
	const trimmed = value.trim().replace(/^["'`<]+|["'`>,;.]+$/g, "");
	return trimmed && !trimmed.includes("://") && trimmed.includes(".") ? `https://${trimmed}` : trimmed;
}

/** "https://mcp.paymug.com/v1" → "Paymug". */
export function mcpNameFromUrl(url: string): string {
	let host: string;
	try { host = new URL(url).hostname.toLowerCase(); } catch { return "MCP Server"; }
	const labels = host.replace(/^(?:(?:www|mcp|api|app)\.)+/, "").split(".");
	const base = labels[labels.length - 2] ?? labels[0] ?? "mcp";
	return base.charAt(0).toUpperCase() + base.slice(1);
}

function server(url: string, secret: string, name?: unknown, auth: McpAuth = "bearer", headerName?: string): McpServerInput | null {
	const clean = normalizeMcpUrl(url);
	const token = secret.trim();
	if (!clean || !token || token.includes("•")) return null;
	return { name: typeof name === "string" && name.trim() ? name.trim().slice(0, 80) : mcpNameFromUrl(clean), url: clean, auth, headerName: auth === "header" ? headerName : null, secret: token };
}

const isRecord = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);
const firstString = (entry: Record<string, unknown>, keys: string[]) => keys.map((key) => entry[key]).find((value): value is string => typeof value === "string");

function serverFromEntry(entry: Record<string, unknown>, name?: string): McpServerInput | null {
	const url = firstString(entry, ["url", "serverUrl", "server_url", "endpoint", "baseUrl", "httpUrl"]);
	if (!url) return null;
	if (isRecord(entry.headers)) {
		const headers = Object.entries(entry.headers).filter((pair): pair is [string, string] => typeof pair[1] === "string");
		const pair = headers.find(([key]) => key.toLowerCase() === "authorization") ?? headers.find(([key]) => !["content-type", "accept"].includes(key.toLowerCase()));
		if (pair) {
			const bearer = pair[0].toLowerCase() === "authorization" && /^bearer /i.test(pair[1]);
			return server(url, bearer ? pair[1].slice(7) : pair[1], name ?? entry.name, bearer ? "bearer" : "header", pair[0]);
		}
	}
	return server(url, firstString(entry, ["token", "apiKey", "api_key", "key", "secret", "bearer", "accessToken", "access_token"]) ?? "", name ?? entry.name);
}

/** The end of the object opening at `start`, skipping braces inside strings. */
function matchingBrace(text: string, start: number): number {
	let depth = 0;
	let inString = false;
	for (let index = start; index < text.length; index++) {
		const char = text[index];
		if (inString) {
			if (char === "\\") index++;
			else if (char === '"') inString = false;
		} else if (char === '"') inString = true;
		else if (char === "{") depth++;
		else if (char === "}" && --depth === 0) return index;
	}
	return -1;
}

const NOTHING: Found = { servers: [], rest: "" };

function fromJson(text: string): Found {
	const start = text.indexOf("{");
	const end = start < 0 ? -1 : matchingBrace(text, start);
	if (end < 0) return NOTHING;
	let value: unknown;
	try { value = JSON.parse(text.slice(start, end + 1)); } catch { return NOTHING; }
	if (!isRecord(value)) return NOTHING;
	const rest = text.slice(0, start) + text.slice(end + 1);
	for (const key of ["mcpServers", "servers", "mcp"]) {
		const table = value[key];
		if (isRecord(table)) return { servers: Object.entries(table).flatMap(([name, entry]) => (isRecord(entry) ? serverFromEntry(entry, name) ?? [] : [])), rest };
	}
	const single = serverFromEntry(value);
	return single ? { servers: [single], rest } : NOTHING;
}

function fromLines(text: string): Found {
	let name: string | undefined;
	let url: string | undefined;
	let secret: string | undefined;
	let auth: McpAuth = "bearer";
	let headerName: string | undefined;
	const kept: string[] = [];
	for (const line of text.split("\n")) {
		const match = /^\s*([A-Za-z][A-Za-z0-9 _-]{0,39}?)\s*[:=]\s*(.+?)\s*$/.exec(line);
		if (!match || /^\s*https?:\/\//i.test(line)) {
			if (!url && /^\s*https?:\/\/\S+\s*$/i.test(line)) url = line.trim();
			else kept.push(line);
			continue;
		}
		const key = match[1].toLowerCase().replace(/[^a-z0-9]/g, "");
		const value = match[2].replace(/^["'`]+|["'`,]+$/g, "");
		if (["name", "server", "servername", "label", "title", "mcpname"].includes(key)) name = value;
		else if (["url", "serverurl", "mcpurl", "mcpserverurl", "endpoint", "baseurl", "address", "mcpendpoint"].includes(key)) url = value;
		else if (key === "authorization") {
			if (/^bearer /i.test(value)) secret = value.slice(7);
			else { auth = "header"; headerName = "Authorization"; secret = value; }
		} else if (["token", "apikey", "key", "secret", "bearer", "bearertoken", "accesstoken", "authtoken", "apisecret", "mcptoken", "mcpkey", "credential", "credentials"].includes(key)) secret = value;
		else if (/^x-[a-z0-9-]+$/i.test(match[1])) { auth = "header"; headerName = match[1]; secret = value; }
		else kept.push(line);
	}
	const found = url && secret ? server(url, secret, name, auth, headerName) : null;
	return found ? { servers: [found], rest: kept.join("\n") } : NOTHING;
}

const HOST = String.raw`[A-Za-z0-9][A-Za-z0-9.\-]*\.[A-Za-z]{2,}(?::\d+)?(?:\/[^\s,;)"'\`>]*)?`;
const LABELED_URL = new RegExp(String.raw`\(?\b(?:endpoint|url|server|address|mcp(?:[ _-]?(?:url|server|endpoint))?)\b\)?\s*(?:[:=]|\bis\b)?\s*["'\`<]?((?:https?:\/\/)?` + HOST + ")", "i");
const LABELED_SECRET = /\(?\b(?:api[ _-]?key|access[ _-]?token|auth[ _-]?token|bearer(?:[ _-]?token)?|token|secret|key)\b\)?\s*(?:[:=]|\bis\b)?\s*["'`]?((?=[A-Za-z0-9._~+/=-]*[\d_-])[A-Za-z0-9][A-Za-z0-9._~+/=-]{7,})/i;

/** "token caf_…, endpoint store.example.com/api/mcp". */
function fromSentence(text: string): Found {
	const labeled = LABELED_SECRET.exec(text);
	// Without a mention of MCP, a hyphenated word after "key" is only a secret if it holds a digit.
	const usable = labeled && (/mcp|bearer/i.test(text) || /\d/.test(labeled[1])) ? labeled : null;
	const shaped = [...new Set(secretsIn(text))];
	const secret = usable?.[1] ?? (shaped.length === 1 ? shaped[0] : undefined);
	if (!secret) return NOTHING;
	const labeledUrl = LABELED_URL.exec(text);
	const plainUrl = labeledUrl ? null : new RegExp(URL_PATTERN.source, "i").exec(text) ?? /(?<![@\w./-])[A-Za-z0-9][A-Za-z0-9-]*(?:\.[A-Za-z0-9-]+)+\/[^\s,;)"'`>]+/.exec(text);
	const address = labeledUrl?.[1] ?? plainUrl?.[0];
	const found = address ? server(address, secret) : null;
	if (!found) return NOTHING;
	const used = [usable?.[0] ?? secret, labeledUrl?.[0] ?? plainUrl![0]];
	return { servers: [found], rest: used.reduce((rest, part) => rest.replace(part, " "), text) };
}

/** An address given with no secret ("connect the MCP at https://…"): only when the text speaks of MCP. */
function fromBareUrl(text: string): Found {
	if (!/\bmcp\b/i.test(text)) return NOTHING;
	const url = new RegExp(URL_PATTERN.source, "i").exec(text)?.[0];
	if (!url) return NOTHING;
	const clean = normalizeMcpUrl(url);
	return { servers: [{ name: mcpNameFromUrl(clean), url: clean, auth: "none", headerName: null, secret: null }], rest: text.replace(url, " ") };
}

/** Whether `rest` holds a request of its own and not only the words used to hand over a server. */
export function hasMcpRequest(rest: string): boolean {
	const left = rest.replace(/\b(?:please|connect|add|use|save|me|to|this|the|my|new|here|is|mcp|server|servers|endpoint|url|token|key)\b/gi, " ");
	return left.split(/[^\p{L}]+/u).filter((word) => word.length > 1).length >= 2;
}

export function parseMcpText(text: string): ParsedMcpText {
	let found = fromJson(text);
	if (!found.servers.length) found = fromLines(text);
	if (!found.servers.length) found = fromSentence(text);
	// A secret that matched no address must not be waved through as a server without one.
	if (!found.servers.length && !looksLikeSecret(text)) found = fromBareUrl(text);
	let redacted = text;
	for (const { secret } of found.servers) if (secret && secret.length >= 4) redacted = redacted.split(secret).join(HIDDEN_SECRET);
	return { servers: found.servers, redacted, rest: found.servers.length ? found.rest.trim() : text };
}
