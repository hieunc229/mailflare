import type { PrepareStepFunction, ToolSet } from "ai";
import type { readChatFile } from "./file-utils";
import type { ChatToolPlan, ChatToolRequest } from "./tool-routing-types";
import type { AgentEmailBatch } from "./types";

const fileReference = /\b(?:files?|attached|uploads?|uploaded|csv|tsv|spreadsheet|rows?|columns?|docx|documents?)\b/i;
const writing = /\b(?:draft|write|compose|prepare|generate|personali[sz]e|reach out|email (?:each|every|all|these|those|them))\b/i;
const analysis = /\b(?:look at|read|inspect|summari[sz]e|analy[sz]e|extract|count|list|how many|translate|review)\b/i;
const otherActions = /\b(?:reply|replies|forward|thread|edit|delete|move|archive|unsubscribe|snooze|remind|save as|(?:schedule|book|update) (?:a|an|the|this|my)|send (?:at|on|tomorrow|later)|set up|create (?:a |an )?(?:event|rule|meeting)|plugins?|mcp)\b/i;
const calendarRead = /\b(?:my calendar|my availability|my schedule|free (?:time|slots?)|when (?:i(?:'m| am) free|am i free)|check (?:the )?calendar)\b/i;
const calendarTools = ["get_calendars", "get_schedule", "find_free_time", "search_events", "get_event"];
const mailRead = /\b(?:inbox|mailbox|sent mail|sent folder|(?:previous|past|prior|sent) (?:emails?|messages?|conversations?)|correspondence|contacted|emailed|written to|search (?:my |the )?(?:mail|emails?))\b/i;
const mailTools = ["search_emails", "list_emails", "get_email", "get_thread"];

/** Only the user's request can opt into other sources. Never match file names, headings or tool output. */
function extraSources(text: string) {
	const tools: string[] = [];
	if (mailRead.test(text)) tools.push(...mailTools);
	if (/\b(?:my contacts|address book|(?:search|check|look up) (?:the )?contacts)\b/i.test(text)) tools.push("search_contacts");
	if (calendarRead.test(text)) tools.push(...calendarTools);
	if (/\btemplates?\b/i.test(text)) tools.push("list_templates", "get_template");
	return tools;
}

/** A failed read has no tool result, so the model can correct its arguments. */
function prepareTools({ fileCount, sources, task, recipientCount = 0 }: ChatToolPlan): PrepareStepFunction<ToolSet> {
	return ({ steps }) => {
		const results = steps.flatMap((step) => step.toolResults);
		const pages = results.filter((result) => result.toolName === "read_file").map((result) => result.output as ReturnType<typeof readChatFile>);
		if (fileCount && !pages.length) return { activeTools: ["read_file"] };

		const completed = new Set(pages.filter((page) => !page.hasMore).map((page) => page.file));
		const activeTools = completed.size < fileCount ? ["read_file"] : [];
		const usedTemplate = results.some((result) => result.toolName === "get_template");
		activeTools.push(...sources.filter((name) => !usedTemplate || (name !== "get_template" && name !== "list_templates")));
		if (task === "read") return { activeTools };

		// Count each table once, even when read in pages. Leave room for several batches.
		const tables = new Map<string, number>();
		for (const page of pages) if ("matchedRows" in page && typeof page.matchedRows === "number") tables.set(page.file, page.matchedRows);
		const rows = [...tables.values()].reduce((sum, count) => sum + count, recipientCount);
		const knownCount = tables.size === fileCount;
		const batches = results.filter((result) => result.toolName === "propose_emails").map((result) => result.output as AgentEmailBatch);
		const proposed = batches.reduce((sum, batch) => sum + batch.items.length + batch.skipped.length, 0);
		if (results.some((result) => result.toolName === "draft_email") || (batches.length && knownCount && proposed >= rows)) {
			return { activeTools: [] };
		}
		if (task === "auto" && knownCount && !rows) return { activeTools };
		const single = task === "single" || (task === "auto" && knownCount && rows === 1);
		if (!batches.length && (single || (task === "auto" && !tables.size))) activeTools.push("draft_email");
		if (!single) activeTools.push("propose_emails");
		return { activeTools };
	};
}

function normalizedWords(text: string) {
	return " " + text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim() + " ";
}

function isTextOnly(text: string) {
	return /^(?:hi|hello|hey|thanks|thank you)[!. ]*$/i.test(text.trim())
		|| /^(?:please )?(?:rewrite|rephrase|polish|proofread|translate)\b[^:\n]*[:\n]\s*\S/i.test(text.trim());
}

/** Narrow clear requests only. The SDK intersects activeTools with the account's enabled tools. */
export function chatToolFilter(request: ChatToolRequest): PrepareStepFunction<ToolSet> | undefined {
	const { text, fileCount, uploaded, previousText = "" } = request;
	if (request.resume || request.mcpAddress) return;
	if (!uploaded && isTextOnly(text)) return () => ({ activeTools: [] });

	const continuing = /^(?:please )?(?:continue|go ahead|do it|next batch|keep going)[.! ]*$/i.test(text.trim());
	const intent = continuing && fileCount ? previousText : text;
	if (otherActions.test(intent)) return;
	const words = normalizedWords(intent);
	if (request.mcpServers.some(({ name }) => words.includes(normalizedWords(name)))) return;
	const drafting = writing.test(intent.replace(/\b(?:the|my|this|that|attached) draft\b/gi, ""));
	const addresses = intent.match(/[^\s<>@,]+@[^\s<>@,]+\.[^\s<>@,]+/g) ?? [];
	const sources = extraSources(intent.replace(/\b(?:do not|don't|without|never)\s+(?:check|use|search|look at|access)\b[^.,;\n]*/gi, ""));
	const followUp = drafting && !addresses.length && (continuing || fileReference.test(previousText) || /\b(?:each|everyone|them|these|the list|recipients?|outreach)\b/i.test(intent));
	const fromFile = fileCount && (uploaded || fileReference.test(intent) || followUp);
	if (fromFile && (drafting || analysis.test(intent))) {
		const single = /\b(?:(?:only|just) (?:the )?first|one recipient)\b/i.test(intent) || (addresses.length === 1 && !/\b(?:each|everyone|all|recipients?)\b/i.test(intent));
		return prepareTools({ fileCount, sources, task: !drafting ? "read" : single ? "single" : "auto" });
	}
	if (uploaded || continuing || fileReference.test(text)) return;
	if (drafting && addresses.length && /\b(?:e-?mails?|draft|write to)\b/i.test(text)) {
		return prepareTools({ fileCount: 0, sources, task: addresses.length === 1 ? "single" : "batch", recipientCount: addresses.length });
	}
	if (!drafting && sources.length && /^(?:what(?:'s| is) (?:on|in) my (?:calendar|schedule|inbox)|when am i free|show (?:me )?my (?:calendar|schedule|inbox))\b/i.test(text.trim())) return () => ({ activeTools: sources });
}
