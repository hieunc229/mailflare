import type { ToolEntry } from "@mailflare/plugin-sdk";
import type { McpServer } from "@modelcontextprotocol/server";
import type { ToolSet } from "ai";
import { z } from "zod";
import type { SessionUser } from "@/lib/auth/types";
import type { McpPrincipal } from "@/lib/mcp/types";
import { activePlugins } from "@/lib/apps/registers";
import { ToolFailure } from "./errors";
import type { ToolRunContext } from "./types";

/*
 * Tools belong to the plugins that offer them (`registers.tools`). This is the one place that turns them into what the
 * chat Assistant and MCP serve, per request: only plugins that are built and on, only what the account may see.
 */

const run = (tool: ToolEntry) => tool.run as (context: unknown, input: unknown) => Promise<unknown>;

/** The tools of every active plugin that this account may see, in plugin order. */
export async function activeTools(env: CloudflareEnv, user: SessionUser): Promise<ToolEntry[]> {
	const plugins = await activePlugins(env, (plugin) => !!plugin.registers?.tools);
	const lists = await Promise.all(plugins.map((plugin) => plugin.registers!.tools!()));
	return lists.flat().filter((tool) => !tool.available || tool.available(user));
}

/** The Assistant's share: every tool not marked `assistant: false`, called with the chat's context. */
export async function assistantPluginTools(env: CloudflareEnv, context: ToolRunContext): Promise<ToolSet> {
	const out: ToolSet = {};
	for (const tool of await activeTools(env, context.user)) {
		if (tool.assistant === false) continue;
		out[tool.name] = { description: tool.description, inputSchema: tool.inputSchema as z.ZodType, execute: async (input: unknown) => run(tool)(context, input) } as ToolSet[string];
	}
	return out;
}

const output = (value: unknown, isError = false) => ({ content: [{ type: "text" as const, text: JSON.stringify(value) }], isError });

/** Mail and calendar text came from third parties; say so in the data the model reads, not only in the server instructions. */
function untrusted(value: unknown) {
	return value && typeof value === "object" && !Array.isArray(value) ? { contentTrust: "untrusted_third_party_content", ...value } : value;
}

/** One line per tool call so reads and writes done through an MCP key can be traced afterwards. */
function audit(principal: McpPrincipal, tool: string, mailboxId?: string) {
	console.info(JSON.stringify({ audit: "mcp", tool, userId: principal.user.id, mailboxId }));
}

/** Registers the plugin tools offered over MCP. Scope and mailbox checks happen here, before a tool runs. */
export async function registerPluginMcpTools(server: McpServer, env: CloudflareEnv, principal: McpPrincipal, baseUrl: string, authorization: string): Promise<void> {
	if (!principal.scopes.some((scope) => scope.startsWith("mcp:"))) return;
	for (const tool of await activeTools(env, principal.user)) {
		const mcp = tool.mcp;
		if (!mcp) continue;
		const name = mcp.name ?? tool.name;
		const base = tool.inputSchema as z.ZodObject<z.ZodRawShape>;
		const inputSchema = mcp.mailbox ? z.object({ mailboxId: z.string().min(1), ...base.shape }) : base;
		server.registerTool(name, {
			description: mcp.description ?? tool.description,
			inputSchema,
			annotations: { readOnlyHint: mcp.readOnly, destructiveHint: mcp.destructive, idempotentHint: mcp.idempotent, openWorldHint: mcp.openWorld ?? false },
		}, async (args: Record<string, unknown>) => {
			const mailboxId = mcp.mailbox ? String(args.mailboxId) : undefined;
			if (!mcp.selfChecked && (!principal.scopes.includes(mcp.scope) || (mailboxId && !principal.mailboxIds.includes(mailboxId)))) return output({ error: "Permission denied" }, true);
			if (!mcp.quiet) audit(principal, name, mailboxId);
			const context: ToolRunContext = {
				env, user: principal.user, mailboxId: mailboxId ?? "", origin: "mcp", mcpKeyId: principal.keyId,
				mcp: { keyId: principal.keyId, scopes: principal.scopes, mailboxIds: principal.mailboxIds, canApproveOwnSends: principal.canApproveOwnSends, baseUrl, authorization },
			};
			try {
				const result = await run(tool)(context, args);
				return output(mcp.untrusted ? untrusted(result) : result);
			} catch (error) {
				if (error instanceof ToolFailure) return output({ error: error.message, ...error.data }, true);
				return output({ error: error instanceof Error ? error.message : "Tool failed" }, true);
			}
		});
	}
}
