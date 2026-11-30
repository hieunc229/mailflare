import { normalizeMcpUrl } from "./parse-utils";
import type { McpServer } from "./types";

const slug = (value: string) => value.toLowerCase().replace(/[^a-z0-9]/g, "");

function parseUrl(value: string): URL | null {
	try { return new URL(normalizeMcpUrl(value)); } catch { return null; }
}

/** The server at this address: the same host, and the same path when the address has one. */
function findByAddress(servers: McpServer[], address: string): McpServer | null {
	const url = parseUrl(address);
	if (!url) return null;
	const path = (value: URL) => value.pathname.replace(/^\/+|\/+$/g, "");
	return servers.find((server) => {
		const other = parseUrl(server.url);
		return !!other && other.hostname === url.hostname && (!path(url) || path(other) === path(url));
	}) ?? null;
}

/** The server the user means: its id, name or address, or a name only one server's contains. Never a guess. */
export function findMcpServer(servers: McpServer[], wanted: string): McpServer | null {
	const name = slug(wanted);
	const exact = servers.find((server) => server.id === wanted) ?? (name ? servers.find((server) => slug(server.name) === name) : undefined) ?? findByAddress(servers, wanted);
	if (exact) return exact;
	if (name.length < 3) return null;
	const partial = servers.filter((server) => slug(server.name).includes(name));
	return partial.length === 1 ? partial[0] : null;
}

/** The servers whose address appears in `text`. */
export function mentionedMcpServers(servers: McpServer[], text: string): McpServer[] {
	const addresses = text.match(/(?<![@\w.-])(?:https?:\/\/)?[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+(?::\d+)?(?:\/[^\s,;)"'`>]*)?/g) ?? [];
	return [...new Set(addresses.flatMap((address) => findByAddress(servers, address.replace(/[.]+$/, "")) ?? []))];
}
