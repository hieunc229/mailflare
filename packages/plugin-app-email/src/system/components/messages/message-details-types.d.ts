import type { Message } from "@mailflare/plugin-sdk/host/hooks/types";

export type MessageDetailsMessage = Pick<
	Message,
	| "id"
	| "direction"
	| "fromAddr"
	| "fromContactName"
	| "toAddr"
	| "ccAddr"
	| "bccAddr"
	| "replyTo"
	| "subject"
	| "createdAt"
>;

export type MessageDetailsPopoverProps = {
	message: MessageDetailsMessage;
	open: boolean;
	onOpenChange: (open: boolean) => void;
};
