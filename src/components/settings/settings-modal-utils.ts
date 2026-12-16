export const SETTINGS_PARAM = "settings";

const SECTIONS = ["appearance", "inbox", "account", "credentials", "notifications", "import-export", "mailboxes", "plugins"] as const;
const ALIASES: Record<string, string> = { "security": "credentials/password", "devices": "credentials/devices", "api-keys": "credentials/api-keys", "app-passwords": "credentials/app-passwords", "mcp-credentials": "credentials/mcp", "connections": "credentials", "auto-reply": "inbox", "rules": "inbox/rules", "import": "import-export", "export": "import-export" };

export type SettingsSection = (typeof SECTIONS)[number];

/** Reads a `?settings=` value such as `inbox`, `credentials/api-keys` or `mailboxes/<id>`. Unknown values open Appearance. */
export function parseSettingsParam(value: string): { section: SettingsSection; sub?: string; mailboxId?: string; pluginId?: string } {
	const [name = "", id] = canonicalSettingsValue(decodeSlashes(value)).split("/").filter(Boolean);
	const section = SECTIONS.find((item) => item === name) ?? "appearance";
	return { section, sub: section === "credentials" || section === "inbox" ? id : undefined, mailboxId: section === "mailboxes" ? id : undefined, pluginId: section === "plugins" ? id : undefined };
}

/** A value that arrives with its slashes still encoded (`credentials%2Fapi-keys`) reads the same as one without. */
function decodeSlashes(value: string): string {
	return value.replace(/%2F/gi, "/");
}

/** The current name of a `?settings=` value: an old section name becomes its new one (`mcp-credentials` -> `credentials/mcp`). */
export function canonicalSettingsValue(value: string): string {
	value = decodeSlashes(value);
	// Promotions moved into Subscriptions.
	if (value === "inbox/promotions") return "inbox/subscriptions";
	if (value === "inbox/notifications") return "notifications";
	if (value === "inbox/import-export") return "import-export";
	const [name = "", ...rest] = value.split("/").filter(Boolean);
	const moved = ALIASES[name];
	return moved && moved !== name ? [moved, ...rest].join("/") : value;
}

/** The current page's URL with the settings modal opened on `value`, or closed when it is null. */
export function getSettingsHref(pathname: string, search: string, value: string | null): string {
	const params = new URLSearchParams(search);
	if (value === null) params.delete(SETTINGS_PARAM);
	else params.set(SETTINGS_PARAM, value);
	// A slash is allowed in a query, so `credentials/api-keys` stays readable in the address bar.
	const query = params.toString().replace(/%2F/gi, "/");
	return query ? `${pathname}?${query}` : pathname;
}

/** Maps a legacy `/settings/...` URL to the inbox with the modal open on the same section. */
export function getLegacySettingsHref(pathname: string, search: string, hash: string): string {
	const value = canonicalSettingsValue(pathname.replace(/^\/settings\/?/, "").replace(/\/$/, "") || "appearance");
	return `${getSettingsHref("/inbox", search, value)}${hash}`;
}
