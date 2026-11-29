import { defaultTranslator } from "@/lib/i18n/utils";
import type { Translator } from "@/lib/i18n/utils";

export type SharedFileLink = { filename: string; size: number; url: string };

export function escapeHtml(value: string): string {
	return value.replace(/[&<>"']/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character] ?? character);
}

/** A short type badge such as PDF or XLSX, and a matching colour that survives mail clients stripping CSS. */
function fileBadge(filename: string): { label: string; color: string } {
	const extension = /\.([A-Za-z0-9]{1,8})$/.exec(filename)?.[1]?.toUpperCase() ?? "";
	const colors: Record<string, string> = {
		PDF: "#dc2626",
		DOC: "#2563eb", DOCX: "#2563eb",
		XLS: "#15803d", XLSX: "#15803d", CSV: "#15803d",
		PPT: "#ea580c", PPTX: "#ea580c",
		ZIP: "#7c3aed", RAR: "#7c3aed", "7Z": "#7c3aed",
		PNG: "#0891b2", JPG: "#0891b2", JPEG: "#0891b2", GIF: "#0891b2", WEBP: "#0891b2",
		TXT: "#525252",
	};
	return { label: extension || "FILE", color: colors[extension] ?? "#525252" };
}

/** The card appended to a message whose large files went out as download links, in the sender's language. */
export function sharedFileNotice(files: SharedFileLink[], _linkDays: number, t: Translator = defaultTranslator) {
	const download = t("attachment.sharedDownload");
	const size = (file: SharedFileLink) => `${(file.size / 1_000_000).toFixed(1)} MB`;
	const text = files.map((file) => `${file.filename} (${size(file)}): ${file.url}`).join("\n");
	const html = files.map((file) => {
		const badge = fileBadge(file.filename);
		const ext = badge.label === "FILE" ? "" : `${badge.label} &middot; `;
		return `<a href="${escapeHtml(file.url)}" target="_blank" rel="noopener noreferrer" style="display:block;margin:0 0 8px 0;text-decoration:none;color:#111827">`
			+ `<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" bgcolor="#f3f4f6" style="border:1px solid #e5e7eb;border-collapse:separate;border-radius:8px;font-family:Arial,Helvetica,sans-serif">`
			+ `<tr>`
			+ `<td width="44" valign="middle" style="padding:12px 0 12px 12px">`
			+ `<table role="presentation" cellpadding="0" cellspacing="0" border="0" bgcolor="${badge.color}" style="border-radius:6px"><tr>`
			+ `<td width="44" height="44" align="center" valign="middle" style="color:#ffffff;font-size:11px;font-weight:bold;font-family:Arial,Helvetica,sans-serif">${escapeHtml(badge.label)}</td>`
			+ `</tr></table></td>`
			+ `<td valign="middle" style="padding:12px;font-family:Arial,Helvetica,sans-serif">`
			+ `<div style="font-size:14px;font-weight:bold;color:#111827;word-break:break-word;overflow-wrap:anywhere">${escapeHtml(file.filename)}</div>`
			+ `<div style="font-size:12px;color:#6b7280;margin-top:2px">${ext}${size(file)}</div>`
			+ `</td>`
			+ `<td valign="middle" align="right" style="padding:12px 14px 12px 0;font-family:Arial,Helvetica,sans-serif;white-space:nowrap">`
			+ `<span style="display:inline-block;padding:8px 14px;border-radius:6px;background:#111827;color:#ffffff;font-size:12px;font-weight:bold">${escapeHtml(download)}</span>`
			+ `</td>`
			+ `</tr></table></a>`;
	}).join("");
	const htmlBlock = `<div>${html}</div>`;
	const textBlock = (body?: string) => [body?.trim(), text].filter(Boolean).join("\n\n");
	return { text, html, htmlBlock, textBlock };
}
