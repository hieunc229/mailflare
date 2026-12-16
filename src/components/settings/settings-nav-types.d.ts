import type { TranslationKey } from "@/lib/i18n/types";

export type SettingsNavItem = {
	href: string;
	labelKey: TranslationKey;
	requiresMailboxAccess?: boolean;
	/** Sub pages, shown under the item and opened as `<item>/<id>`. The first one opens with the item. */
	children?: { id: string; labelKey: TranslationKey; /** Listed only when the administrator has Send as on. */ requiresSendAs?: boolean }[];
	/** The item is a page of its own, so opening it does not open its first sub page. */
	mainPage?: boolean;
	/** Text keys the page uses, so a search can find a setting by its wording. */
	searchPrefixes: string[];
};

export type SettingsNavSection = {
	labelKey: TranslationKey;
	items: SettingsNavItem[];
};
