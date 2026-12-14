import type { MailFolderRole } from "@mailflare/plugin-sdk/mail";
import type { ImapSession } from "./client";

export type ImapFolder = { path: string; name: string; role: MailFolderRole };

/** Special-use flags (RFC 6154), then the names servers without them commonly use. */
const BY_FLAG: Record<string, MailFolderRole> = { "\\sent": "sent", "\\drafts": "drafts", "\\junk": "spam", "\\trash": "trash", "\\archive": "archive" };
const BY_NAME: Record<string, MailFolderRole> = {
	inbox: "inbox", sent: "sent", "sent items": "sent", "sent messages": "sent", "sent mail": "sent", drafts: "drafts", draft: "drafts",
	junk: "spam", spam: "spam", "junk e-mail": "spam", "junk email": "spam", trash: "trash", "deleted items": "trash", "deleted messages": "trash",
	bin: "trash", archive: "archive", archives: "archive",
};
/** Views that only repeat mail kept in another folder, and names that hold no mail. */
const SKIPPED = ["\\all", "\\flagged", "\\important", "\\noselect", "\\nonexistent"];

/** Folder names arrive in IMAP's modified UTF-7: `&` starts base64 UTF-16, with `,` for `/`. */
export function decodeFolderName(value: string): string {
	return value.replace(/&([^-]*)-/g, (_match, encoded: string) => {
		if (!encoded) return "&";
		const bytes = atob(encoded.replace(/,/g, "/"));
		let text = "";
		for (let index = 0; index + 1 < bytes.length; index += 2) text += String.fromCharCode((bytes.charCodeAt(index) << 8) | bytes.charCodeAt(index + 1));
		return text;
	});
}

const unquote = (value: string) => (value.startsWith('"') ? value.slice(1, -1).replace(/\\(["\\])/g, "$1") : value);

/** Every folder that holds mail, the inbox first. */
export async function listFolders(session: ImapSession): Promise<ImapFolder[]> {
	const lines = await session.command('LIST "" "*"');
	const folders: ImapFolder[] = [];
	for (let index = 0; index < lines.length; index += 1) {
		const match = lines[index].match(/^\* LIST \(([^)]*)\) (?:"(?:\\.|[^"])*"|NIL) (.*)$/i);
		if (!match) continue;
		const flags = match[1].toLowerCase().split(/\s+/);
		// A name sent as a literal is on the next line.
		const path = /^\{\d+\}$/.test(match[2]) ? lines[++index] : unquote(match[2]);
		if (!path || flags.some((flag) => SKIPPED.includes(flag))) continue;
		const name = decodeFolderName(path);
		const role = path.toUpperCase() === "INBOX" ? "inbox" : flags.map((flag) => BY_FLAG[flag]).find(Boolean) ?? BY_NAME[name.toLowerCase()] ?? "custom";
		folders.push({ path, name, role });
	}
	return folders.sort((a, b) => Number(b.role === "inbox") - Number(a.role === "inbox"));
}
