import { MAX_CHAT_FILE_CHARS, MAX_CHAT_FILES, MAX_CHAT_FILES_CHARS } from "@/lib/agent/file-utils";
import type { AgentChatFile } from "@/lib/agent/types";
import { listZipEntries, readZipEntryBytes } from "@/lib/import/zip-utils";
import { docxXmlToText } from "./chat-files-utils";
import type { Translator } from "@/lib/i18n/utils";

export const CHAT_FILE_ACCEPT = ".csv,.tsv,.txt,.md,.markdown,.json,.xml,.log,.yaml,.yml,.html,.htm,.eml,.ics,.vcf,.docx";
const MAX_SOURCE_BYTES = 5 * 1024 * 1024;

async function readContent(file: File, extension: string): Promise<string | null> {
	if (extension !== "docx") return file.text();
	const entry = (await listZipEntries(file)).find((item) => item.name === "word/document.xml");
	return entry ? docxXmlToText(new TextDecoder().decode(await readZipEntryBytes(file, entry, MAX_SOURCE_BYTES))) : null;
}

/** Adds the picked files to those already attached. A file with the same name replaces the old one. */
export async function addChatFiles(current: AgentChatFile[], picked: File[], t: Translator): Promise<{ files: AgentChatFile[]; error: string | null }> {
	let files = current;
	let error: string | null = null;
	for (const file of picked) {
		const name = file.name.slice(-200);
		const extension = name.split(".").pop()?.toLowerCase() ?? "";
		if (!CHAT_FILE_ACCEPT.split(",").includes(`.${extension}`)) { error = t("agent.files.unsupported", { name }); continue; }
		const content = file.size <= MAX_SOURCE_BYTES ? await readContent(file, extension).catch(() => null) : "";
		if (content === null) { error = t("agent.files.unreadable", { name }); continue; }
		const others = files.filter((item) => item.name !== name);
		const total = others.reduce((sum, item) => sum + item.content.length, content.length);
		if (file.size > MAX_SOURCE_BYTES || content.length > MAX_CHAT_FILE_CHARS || total > MAX_CHAT_FILES_CHARS) { error = t("agent.files.tooLarge", { name }); continue; }
		if (others.length >= MAX_CHAT_FILES) { error = t("agent.files.tooMany", { count: MAX_CHAT_FILES }); continue; }
		files = [...others, { name, kind: extension === "csv" || extension === "tsv" ? "table" : "text", content }];
	}
	return { files, error };
}
