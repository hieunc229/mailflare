import type { McpServer } from "./mcp/types";

export type ChatToolRequest = {
	text: string;
	previousText?: string;
	fileCount: number;
	uploaded: boolean;
	resume?: boolean;
	mcpAddress: boolean;
	mcpServers: Pick<McpServer, "name">[];
};

export type ChatToolPlan = {
	sources: string[];
	fileCount: number;
	task: "read" | "single" | "batch" | "auto";
	recipientCount?: number;
};
