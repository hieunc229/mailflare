import { z } from "zod";
import { findChatFile, MAX_CHAT_FILE_CHARS, MAX_CHAT_FILES, MAX_CHAT_FILES_CHARS, readChatFile } from "./file-utils";
import type { AgentChatFile, AgentReadFileInput } from "./types";

export const chatFilesSchema = z.array(z.object({ name: z.string().trim().min(1).max(200), kind: z.enum(["table", "text"]), content: z.string().max(MAX_CHAT_FILE_CHARS) }))
	.max(MAX_CHAT_FILES)
	.refine((files) => files.reduce((total, file) => total + file.content.length, 0) <= MAX_CHAT_FILES_CHARS, "Attached files are too large");

export function fileTools(files: AgentChatFile[]) {
	return {
		read_file: {
			description: "Read a file the user attached to the chat: a CSV or other table (returns columns and rows; pass query to keep only rows containing a word such as an email domain, and offset to page), or a text or Word document (returns a page of text; pass offset to continue). Tables hold at most 200 rows per call, so page through large ones.",
			inputSchema: z.object({
				name: z.string().max(200).optional().describe("The file name as listed in the message. May be left out when only one file is attached."),
				query: z.string().max(200).optional().describe("Tables only: keep rows containing this text, ignoring case."),
				offset: z.number().int().min(0).optional().describe("Row (tables) or character (documents) to start from, default 0."),
				limit: z.number().int().min(1).max(20_000).optional().describe("Rows (default 50, max 200) or characters (default 8000, max 20000)."),
			}),
			execute: async (input: AgentReadFileInput) => {
				const file = findChatFile(files, input.name);
				if (!file) throw new Error(`Say which file. Attached: ${files.map((item) => item.name).join(", ")}.`);
				return readChatFile(file, input);
			},
		},
	};
}
