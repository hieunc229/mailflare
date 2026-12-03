import { confirmDestructive } from "@/design-system";
import { authFetch } from "@/lib/auth/client";
import type { McpCredentialList, McpServerInput } from "@/lib/agent/mcp/types";
import type { Translator } from "@/lib/i18n/utils";

type ErrorBody = { error?: string; code?: string };

async function post(server: McpServerInput, allowPlaintext: boolean, id?: string) {
	const response = await authFetch("/api/agent/mcp-credentials", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ server, allowPlaintext, id }) });
	return { ok: response.ok, body: (await response.json().catch(() => ({}))) as ErrorBody };
}

/** Saves a server, warning first when its token would be stored unencrypted. `false` means the user declined. */
export async function saveMcpServer(server: McpServerInput, t: Translator, id?: string): Promise<boolean> {
	let result = await post(server, false, id);
	if (!result.ok && result.body.code === "PLAINTEXT_SECRET") {
		if (!await confirmDestructive({ title: t("mcp.plaintextTitle"), message: t("mcp.plaintextMessage"), confirmLabel: t("mcp.plaintextConfirm") })) return false;
		result = await post(server, true, id);
	}
	if (!result.ok) throw new Error(result.body.error || t("mcp.saveFailed"));
	return true;
}

export async function loadMcpCredentials(): Promise<McpCredentialList> {
	const response = await authFetch("/api/agent/mcp-credentials");
	if (!response.ok) throw new Error("Could not load MCP credentials");
	return response.json() as Promise<McpCredentialList>;
}

export async function mcpCredentialRequest(id: string, method: "PATCH" | "DELETE", fallback: string): Promise<void> {
	const response = await authFetch(`/api/agent/mcp-credentials/${encodeURIComponent(id)}`, { method });
	if (!response.ok) throw new Error(((await response.json().catch(() => ({}))) as ErrorBody).error || fallback);
}

/** The names of the tools a server offers, using the stored token when `id` is given and no new one is typed. */
export async function testMcpServer(server: McpServerInput, fallback: string, id?: string): Promise<string[]> {
	const response = await authFetch("/api/agent/mcp-credentials/test", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ server, id }) });
	const body = (await response.json().catch(() => ({}))) as ErrorBody & { tools?: string[] };
	if (!response.ok || !body.tools) throw new Error(body.error || fallback);
	return body.tools;
}
