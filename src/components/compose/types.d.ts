export type ComposeDraft = {
	id: string;
	mailboxId: string | null;
	fromAddr: string;
	toAddr: string;
	ccAddr?: string | null;
	bccAddr?: string | null;
	subject: string | null;
	textBody: string | null;
	htmlBody: string | null;
	inReplyTo?: string | null;
	references?: string | null;
	threadId?: string | null;
	/** Files already stored on the draft, e.g. carried over by Forward. */
	attachments?: ComposeStoredAttachment[];
	agent?: { revision: number; origin: "chat" | "auto" | "mcp"; scheduledAt: string | null } | null;
};

/** A reply or forward the composer shows at once, while the draft is still being saved. */
export type ComposePreparedDraft = {
	key: string;
	draft: ComposeDraft;
	/** Resolves to the saved draft's id. */
	created: Promise<string>;
	/** A forward's files are copied by the server, so it cannot be sent without the saved draft. */
	needsServerDraft: boolean;
};

export type ComposeStoredAttachment = {
	id: string;
	filename: string;
	size: number;
	type: string;
	disposition: "attachment" | "inline";
};

/** Headers a reply draft carries so the sent message joins its conversation. */
export type ComposeThreading = {
	inReplyTo: string | null;
	references: string | null;
	threadId: string | null;
};

export type DraftResponse = {
	draft?: ComposeDraft;
	error?: string;
};

export type ComposeAttachment = {
	id: string;
	file: File;
};
