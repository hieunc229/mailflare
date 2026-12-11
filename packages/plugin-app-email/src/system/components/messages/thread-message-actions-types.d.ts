import type { ThreadMessage } from "@mailflare/plugin-sdk/host/hooks/types";

export type ThreadMessageActionsProps = {
	message: ThreadMessage;
	mailboxId: string | null;
	ownAddress?: string | null;
	ownAddresses?: string[];
	starOnly?: boolean;
};
