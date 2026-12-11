import type { MessageCounts, MessageFolder } from "@mailflare/plugin-sdk/host/hooks/types";
import type { messages } from "@mailflare/plugin-sdk/host/db/schema";

export type MessageCountRow = Pick<
	typeof messages.$inferSelect,
	"mailboxId" | "folderId" | "direction" | "status" | "read" | "starred" | "snoozedUntil"
> & { total?: number; scheduledTotal?: number };

export type FolderAccumulator = MessageCounts["folders"];

export type CountableFolder = MessageFolder | null;
