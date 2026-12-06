import type { messages } from "@/db/schema";

export type ThreadAnchor = Pick<typeof messages.$inferSelect, "id" | "userId" | "threadId" | "fromAddr" | "toAddr"> & {
	mailboxId: string;
	viewerId: string;
};
