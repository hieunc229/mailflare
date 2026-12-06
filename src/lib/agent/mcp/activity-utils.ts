/** "Paymug · list_orders", shown beside an MCP step in the chat. Only names, never arguments or secrets. */
export function mcpCallDetail(toolName: string | null | undefined, value: unknown): string | undefined {
	if (!toolName?.startsWith("mcp_") || !value || typeof value !== "object") return undefined;
	const { server, tool } = value as { server?: unknown; tool?: unknown };
	return [server, tool].filter((part): part is string => typeof part === "string" && !!part).join(" · ") || undefined;
}

/** The answered calls among stored tool results, newest kept first when they do not all fit. */
export function mcpOutcomes(newestFirst: string[], limit: number): string {
	const kept: string[] = [];
	let room = limit;
	for (const content of newestFirst) {
		if (room <= 0 || !/"status":"(?:approved|denied|failed)"/.test(content)) continue;
		kept.unshift(content.slice(0, room));
		room -= content.length;
	}
	return kept.join("\n");
}
