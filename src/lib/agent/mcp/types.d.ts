export type McpAuth = "none" | "bearer" | "header";

/** Connection details of one server, with the plain secret. Never sent back to the browser once saved. */
export type McpServerInput = {
	name: string;
	url: string;
	auth: McpAuth;
	headerName?: string | null;
	secret?: string | null;
};

/** A server pasted into a chat and not saved: the browser keeps it and sends it with each request. */
export type McpTemporaryServer = McpServerInput & { id: string };

/** A server the assistant may use in this request. */
export type McpServer = McpTemporaryServer & { saved: boolean; allowedTools: string[] };

/** What the browser is told about a saved server. */
export type McpCredentialSummary = {
	id: string;
	name: string;
	url: string;
	auth: McpAuth;
	headerName: string | null;
	encrypted: boolean;
	hasSecret: boolean;
	allowedTools: string[];
	createdAt: string;
};

export type McpCredentialList = { servers: McpCredentialSummary[]; encryptionAvailable: boolean };

export type McpTool = { name: string; description: string; inputSchema: unknown; readOnly: boolean };

export type McpConnection = {
	listTools: () => Promise<McpTool[]>;
	callTool: (name: string, args: Record<string, unknown>) => Promise<{ text: string; isError: boolean }>;
};
