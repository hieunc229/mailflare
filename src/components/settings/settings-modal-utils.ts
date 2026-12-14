export const SETTINGS_PARAM = "settings";

const SECTIONS = ["appearance", "inbox", "account", "security", "api-keys", "app-passwords", "mcp-credentials", "rules", "mailboxes", "import", "export", "plugins"] as const;
const ALIASES: Record<string, SettingsSection> = { "auto-reply": "inbox", "import-export": "import" };

export type SettingsSection = (typeof SECTIONS)[number];

/** Reads a `?settings=` value such as `inbox` or `mailboxes/<id>`. Unknown values open Appearance. */
export function parseSettingsParam(value: string): { section: SettingsSection; mailboxId?: string; pluginId?: string } {
	const [name = "", id] = value.split("/").filter(Boolean);
	const section = SECTIONS.find((item) => item === name) ?? ALIASES[name] ?? "appearance";
	return { section, mailboxId: section === "mailboxes" ? id : undefined, pluginId: section === "plugins" ? id : undefined };
}

/** The current page's URL with the settings modal opened on `value`, or closed when it is null. */
export function getSettingsHref(pathname: string, search: string, value: string | null): string {
	const params = new URLSearchParams(search);
	if (value === null) params.delete(SETTINGS_PARAM);
	else params.set(SETTINGS_PARAM, value);
	const query = params.toString();
	return query ? `${pathname}?${query}` : pathname;
}

/** Maps a legacy `/settings/...` URL to the inbox with the modal open on the same section. */
export function getLegacySettingsHref(pathname: string, search: string, hash: string): string {
	const value = pathname.replace(/^\/settings\/?/, "").replace(/\/$/, "") || "appearance";
	return `${getSettingsHref("/inbox", search, value)}${hash}`;
}
