import type { ToolEntry } from "@mailflare/plugin-sdk";
import type { ToolRunContext } from "@mailflare/plugin-sdk/host/lib/tools/types";

type Tool = { description: string; inputSchema: unknown; execute: (input: never) => Promise<unknown> };

/**
 * Entries for a group of tools written as a factory of the chat context (`readTools(context)`): the descriptions and
 * schemas are read once from a throwaway context (the factories only capture it), and each run builds the group for the
 * real context. `options` is added to every entry, `per` to the named one.
 */
export function entriesFromToolSet(make: (context: ToolRunContext) => Record<string, Tool>, options: Partial<ToolEntry> = {}, per: Record<string, Partial<ToolEntry>> = {}): ToolEntry[] {
	const described = make({} as ToolRunContext);
	return Object.entries(described).map(([name, tool]) => ({
		name,
		description: tool.description,
		inputSchema: tool.inputSchema,
		run: ((context: ToolRunContext, input: unknown) => make(context)[name].execute(input as never)) as ToolEntry["run"],
		...options,
		...per[name],
	}));
}
