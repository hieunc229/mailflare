/** Everything plugin UI may use: the same design system, icons and language as core. */
import type { PluginUi } from "./ui-types";

export type { ConversationNotesControls, PluginSlotName, PluginSlotProps, PluginUi } from "./ui-types";
export * from "../../design-system";
export { Eye, EyeOff, Info, Link2, Puzzle } from "../../components/icons";
export { cn } from "../../lib/utils";
export { authFetch as apiFetch } from "../../lib/auth/client";
export { getCachedComposePreferences, loadComposePreferences, updateComposePreferences } from "../../components/compose/compose-preferences-utils";
/** The status cards of the Domains page, for the `domains.detail` slot. */
export { default as CredentialRow } from "../../app/(admin)/domains/CredentialRow";
export { StatusBadge, StatusRow } from "../../app/(admin)/domains/status-row";
export { useLanguage } from "../../components/language-provider";
export { formatUserDate } from "../../lib/time/utils";

export function definePluginUi(ui: PluginUi): PluginUi {
	return ui;
}

type Strings = Record<string, Record<string, string>> & { en: Record<string, string> };

/** Translates a plugin's own strings: the user's language when the plugin has it, else English. */
export function translate(strings: Strings, locale: string, key: string, values?: Record<string, string | number>): string {
	const bundle = strings[locale] ?? strings[locale.split("-")[0]];
	const text = bundle?.[key] ?? strings.en[key] ?? key;
	return values ? text.replace(/\{(\w+)\}/g, (match, name: string) => String(values[name] ?? match)) : text;
}
