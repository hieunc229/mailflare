import { confirmDialog } from "@/design-system";
import { loadMcpCredentials, saveMcpServer } from "@/components/settings/mcp-credentials-utils";
import { readAlwaysSaveMcp } from "@/components/settings/mcp-preferences-utils";
import type { McpServerInput, McpTemporaryServer } from "@/lib/agent/mcp/types";
import type { Translator } from "@/lib/i18n/utils";
import type { McpOfferResult } from "./types";

/**
 * Takes in servers pasted into the chat: saves them when the user says so (or always does), and returns the rest
 * as temporary ones, which the panel holds in memory for this chat.
 */
export async function offerToSaveMcpServers(pasted: McpServerInput[], t: Translator): Promise<McpOfferResult> {
	const secure = pasted.filter((server) => server.url.startsWith("https://"));
	const result: McpOfferResult = { temporary: [], saved: [], known: [], error: secure.length < pasted.length ? t("agent.mcp.invalidAddress") : null };
	// An address alone that is already saved is only a mention of that server.
	const savedUrls = new Set(await loadMcpCredentials().then((list) => list.servers.map((server) => server.url)).catch(() => []));
	result.known = secure.filter((server) => !server.secret && savedUrls.has(server.url));
	const usable = secure.filter((server) => !result.known.includes(server));
	if (!usable.length) return result;
	const save = readAlwaysSaveMcp() || await confirmDialog({
		title: t("agent.mcp.saveTitle"),
		message: t("agent.mcp.saveMessage", { servers: usable.map((server) => `${server.name} (${server.url})`).join(", ") }),
		confirmLabel: t("agent.mcp.save"),
		cancelLabel: t("agent.mcp.chatOnly"),
	});
	for (const server of usable) {
		try {
			if (save && await saveMcpServer(server, t)) { result.saved.push(server); continue; }
		} catch (cause) {
			result.error = cause instanceof Error ? cause.message : t("mcp.saveFailed");
		}
		result.temporary.push({ ...server, id: `temp_${crypto.randomUUID()}` } satisfies McpTemporaryServer);
	}
	return result;
}
