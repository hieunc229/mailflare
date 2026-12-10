import type { getTableColumns, SQL } from "drizzle-orm";
import type { AppDatabase } from "@mailflare/plugin-sdk/host/db";
import type { messages } from "@mailflare/plugin-sdk/host/db/schema";

export type ListMessage = Omit<typeof messages.$inferSelect, "textBody" | "htmlBody">;

export type MessageListColumns = Omit<ReturnType<typeof getTableColumns<typeof messages>>, "textBody" | "htmlBody">;

export type ConversationPageInput = {
	db: AppDatabase;
	where: SQL | undefined;
	offset: number;
	limit: number;
};

export type ConversationTotals = {
	/** Matching conversations, which pagination counts. */
	total: number;
	/** Matching messages across all those conversations. */
	messageTotal: number;
};

export type ConversationPage = ConversationTotals & {
	ids: string[];
};
