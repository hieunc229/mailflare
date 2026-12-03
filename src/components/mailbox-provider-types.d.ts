import type { MailboxOption } from "./mailbox-provider";

export type MailboxOptionsCache = {
	cached?: MailboxOption[];
	request?: Promise<MailboxOption[]>;
};

export type MailboxSenderOption = {
	id: string;
	senderAddresses: string[];
};
