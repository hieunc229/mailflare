import type { ToolEntry } from "@mailflare/plugin-sdk";
import { and, asc, eq, or } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@mailflare/plugin-sdk/host/db";
import { contacts } from "@mailflare/plugin-sdk/host/db/schema";
import { containsLike } from "@mailflare/plugin-sdk/host/db/sql";
import type { ToolRunContext } from "@mailflare/plugin-sdk/host/lib/tools/types";

/** What Contacts gives the Assistant: finding an address by name. Not offered over MCP. */
export const contactTools: ToolEntry[] = [
	{
		name: "search_contacts",
		description: "Find the user's contacts by part of a name or email address. Use it to get an address before writing to someone named without one.",
		inputSchema: z.object({ query: z.string().trim().min(1).max(200), limit: z.number().int().min(1).max(50).default(20) }),
		assistant: true,
		run: async (context: ToolRunContext, { query, limit }: { query: string; limit?: number }) => ({
			contacts: await getDb(context.env)
				.select({ name: contacts.displayName, email: contacts.email, blocked: contacts.blocked, source: contacts.source })
				.from(contacts)
				.where(and(eq(contacts.userId, context.user.id), or(containsLike(contacts.email, query), containsLike(contacts.displayName, query))))
				.orderBy(asc(contacts.email))
				.limit(limit ?? 20),
		}),
	},
];
