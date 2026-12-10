import type { ToolEntry } from "@mailflare/plugin-sdk";
import type { ToolRunContext } from "@mailflare/plugin-sdk/host/lib/tools/types";
import { CALENDAR_TOOL_NAMES, calendarToolDescriptions, calendarToolSchemas, calendarToolScope, runCalendarTool } from "./calendar-tools";

/** What Calendar gives the Assistant and MCP. An account with Calendar switched off sees none of it. */
export const calendarTools: ToolEntry[] = CALENDAR_TOOL_NAMES.map((name) => ({
	name,
	description: calendarToolDescriptions[name],
	inputSchema: calendarToolSchemas[name],
	assistant: true,
	available: (user) => !!user.calendarEnabled,
	mcp: { scope: calendarToolScope(name), readOnly: calendarToolScope(name) === "mcp:calendar-read", destructive: name === "update_events" || name === "delete_events", untrusted: true },
	run: (context: ToolRunContext, input: unknown) => runCalendarTool(context, name, input),
}));
