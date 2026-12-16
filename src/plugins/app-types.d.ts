/** An app in this build, as the browser needs it (written by scripts/resolve-plugins.mjs into generated-apps.ts). */
export type BuiltApp = {
	id: string;
	/** Plain name from the app's own config; shown when the app has no translation key. */
	name: string;
	labelKey: string | null;
	href: string;
	icon: string;
	menu: boolean;
	order: number;
	account: "calendarEnabled" | "driveEnabled" | null;
	/** `href` and the other address prefixes the app owns. */
	paths: string[];
};
