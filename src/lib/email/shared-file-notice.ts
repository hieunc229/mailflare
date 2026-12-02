import { defaultTranslator } from "@/lib/i18n/utils";
import type { Translator } from "@/lib/i18n/utils";

export type SharedFileLink = { filename: string; size: number; url: string };

export function escapeHtml(value: string): string {
	return value.replace(/[&<>"']/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character] ?? character);
}

/**
 * Email HTML cannot use the app's Tailwind tokens or `theme.css` variables, so each value below is the light-mode
 * hex of a token from src/design-system/tokens/theme.css (Tailwind palette values), written inline and as `bgcolor`
 * so Gmail and Outlook keep the layout. Keep in sync with the token named beside it.
 */
const CARD = {
	font: "Geist,-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif", // font-sans (Geist), system fallbacks
	surface: "#ffffff", // surface
	line: "#e5e5e5", // line (neutral-200)
	title: "#171717", // fg (neutral-900)
	meta: "#525252", // fg-secondary (neutral-600)
	accentTint: "#eff6ff", // accent-tint (blue-50)
	accentSelected: "#dbeafe", // accent-selected (blue-100)
	accentStrong: "#1d4ed8", // accent-strong (blue-700)
	primary: "#2563eb", // primary (blue-600), the app's default Button fill
	onFill: "#ffffff", // on-fill
};

/** A short file-type label such as PDF or XLSX for the neutral accent badge. */
function fileBadge(filename: string): string {
	return /\.([A-Za-z0-9]{1,8})$/.exec(filename)?.[1]?.toUpperCase() ?? "FILE";
}

/** The card appended to a message whose large files went out as download links, in the sender's language. */
export function sharedFileNotice(files: SharedFileLink[], _linkDays: number, t: Translator = defaultTranslator) {
	const download = t("attachment.sharedDownload");
	const size = (file: SharedFileLink) => `${(file.size / 1_000_000).toFixed(1)} MB`;
	const text = files.map((file) => `${file.filename} (${size(file)}): ${file.url}`).join("\n");
	const html = files.map((file) => {
		const badge = fileBadge(file.filename);
		const ext = badge === "FILE" ? "" : `${badge} &middot; `;
		const name = escapeHtml(file.filename);
		return `<a href="${escapeHtml(file.url)}" aria-label="${escapeHtml(download)}: ${name} (${size(file)})" target="_blank" rel="noopener noreferrer" style="display:block;margin:0 0 8px 0;text-decoration:none;color:${CARD.title}">`
			+ `<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" bgcolor="${CARD.surface}" style="border:1px solid ${CARD.line};border-collapse:separate;border-radius:16px;font-family:${CARD.font}">`
			+ `<tr>`
			+ `<td width="44" valign="middle" style="padding:12px 0 12px 12px">`
			+ `<table role="presentation" cellpadding="0" cellspacing="0" border="0" bgcolor="${CARD.accentTint}" style="border:1px solid ${CARD.accentSelected};border-collapse:separate;border-radius:12px"><tr>`
			+ `<td width="42" height="42" align="center" valign="middle" style="color:${CARD.accentStrong};font-size:11px;font-weight:600;font-family:${CARD.font}">${escapeHtml(badge)}</td>`
			+ `</tr></table></td>`
			+ `<td valign="middle" style="padding:12px;font-family:${CARD.font}">`
			+ `<div style="font-size:14px;line-height:20px;font-weight:600;color:${CARD.title};word-break:break-word;overflow-wrap:anywhere">${name}</div>`
			+ `<div style="font-size:12px;line-height:16px;color:${CARD.meta};margin-top:2px">${ext}${size(file)}</div>`
			+ `</td>`
			+ `<td valign="middle" align="right" style="padding:12px 12px 12px 0;font-family:${CARD.font};white-space:nowrap">`
			+ `<span style="display:inline-block;padding:10px 20px;border-radius:12px;background:${CARD.primary};color:${CARD.onFill};font-size:14px;line-height:20px;font-weight:600">${escapeHtml(download)}</span>`
			+ `</td>`
			+ `</tr></table></a>`;
	}).join("");
	const htmlBlock = `<div>${html}</div>`;
	const textBlock = (body?: string) => [body?.trim(), text].filter(Boolean).join("\n\n");
	return { text, html, htmlBlock, textBlock };
}
