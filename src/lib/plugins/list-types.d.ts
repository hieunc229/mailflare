/** How an app appears: the manifest in its package.json (`mailflare.app`). */
export type AppEntry = {
	/** Where the app opens, and its place in the app menu. */
	href: string;
	/** Translation key of its name. Optional: without it the menu shows the plugin's own `name`. */
	labelKey?: string;
	/** An https address or an image in the package (default `icon.png`); in the built catalog, the address it is served at. */
	icon?: string;
	/** Listed in the app menu and on the Launcher. */
	menu?: boolean;
	/** Place in the menu, lowest first (default 100). */
	order?: number;
	/** The per-account switch that decides whether this account may open it. */
	account?: "calendarEnabled" | "driveEnabled";
	/** Directories under `src/app/api` whose routes belong to the app. */
	routes: string[];
	/** Address prefixes the app owns besides `href`: it serves everything below them. */
	pages: string[];
};

export type CatalogPlugin = {
	id: string;
	name: string;
	description: string | null;
	version: string;
	/** A connector that is in use is never removed; a feature can be removed (its data is kept). */
	kind: "app" | "feature" | "database" | "sending" | "receiving" | "provider";
	/** A former core feature or app: kept by builds that cannot tell whether it is used. */
	legacy: boolean;
	/** Always in the build and never switched off or removed (Email while apps are being extracted). */
	required?: boolean;
	/** The system versions it works with, as a range. */
	mailflare?: string | null;
	requires: string[];
	/** Hard dependencies with their version ranges. */
	requiresRanges?: Record<string, string>;
	/** Works better with these, when present. */
	uses?: string[];
	usesRanges?: Record<string, string>;
	capabilities: string[];
	/** For database connectors, the `DATABASE_DRIVER` it provides. */
	driver?: string;
	/** The provider id of a mail connector plugin (the value a domain stores). */
	provider?: string;
	/** Directory under `packages/`, for reading the same package upstream. */
	package?: string;
	/** Only for `kind: "app"`. */
	app?: AppEntry;
	/** Apps only: tables this app owns (its migrations create them, "Remove data" drops them). */
	tables?: string[];
	/** Apps only: columns that hold object-storage keys, so a backup can record the files this app refers to. */
	files?: { table: string; column: string }[];
	/** Plugin SDK range this plugin works with. */
	sdk?: string;
	/** Every id this plugin had before (`mailflare.oldNames`). */
	oldNames?: string[];
	/** Where the plugin's releases are published (`owner/repository`). */
	repository?: string;
	/** The plugin imports nothing from core or another app (enforced by the resolver). */
	isolated?: boolean;
	/** PostgreSQL trigger functions that belong to those tables. */
	functions?: string[];
	/** When set, "Remove data" is refused with this text. */
	cleanupBlocked?: string;
	/** `empty`: "Remove data" deletes every row and keeps the (empty) tables, because the rest of Mailflare holds foreign keys into them. Default: the tables are dropped. */
	dataRemoval?: "drop" | "empty";
};

/** An address Mailflare itself serves: a page, an API route or a file in `public`. Written by the resolver so Admin can tell what is taken. */
export type CoreAddress = { segments: string[]; catchAll: boolean; file: string; owner?: string };

export type PluginCatalog = { buildId: string; coreVersion: string; /** The GitHub account that holds plugins named without an owner. */ organization?: string; preset: string | null; /** The app an account opens first (`entry` in `mailflare.config.json`). */ entry?: string; /** What Mailflare serves itself: `pages` by browser address, `api` by address below /api. */ coreAddresses?: { pages: CoreAddress[]; api: CoreAddress[] }; included: string[]; available: CatalogPlugin[] };

export type PluginUsage = { used: boolean; reason: string | null };

/**
 * `mailflare.config.json`: each plugin to build at one exact version, `{ "<name>": "1.2.3" }` for the main
 * organization's repository `<name>`, `{ "<owner>/<name>": "1.2.3" }` for another GitHub account (empty: every plugin).
 */
export type PluginListFile = { entry?: string; plugins: Record<string, string> };

export type PluginSyncStatus = {
	/** `manual`: nothing can commit the list, so changes need a redeploy by hand. */
	state: "manual" | "synced" | "failed" | "pending";
	detail: string | null;
	checkedAt: string | null;
};

/** Where the last change to the plugin list stands (Admin → System). */
export type PluginSaveStatus = {
	/** `running`: the GitHub Action is working. `deploying`: it pushed, the new build is not live yet. `failed`: it did not push. `manual`: nothing can push from here, `listFile` is the file to copy. */
	state: "running" | "deploying" | "failed" | "manual" | "done";
	at: string;
	summary: string[];
	runUrl: string | null;
	detail: string | null;
	listFile: string | null;
	setIds: string[];
	removeIds: string[];
	/** When "Undo this change" becomes available (a deploy that has not come by then may be broken), else null. */
	undoAvailableAt: string | null;
	/** Data the admin asked to delete that was kept. Only with `state: "done"` or after a partial clean-up. */
	keptData: string[];
};

export type PluginOverview = {
	buildId: string;
	sync: PluginSyncStatus;
	/** The last save, while its build is not live; null otherwise. */
	save: PluginSaveStatus | null;
	plugins: (CatalogPlugin & {
		inBuild: boolean;
		/** Settings this plugin still lacks; empty when nothing is known to be missing. */
		missing: string[];
		enabled: boolean;
		used: boolean;
		usedBecause: string | null;
		choice: "install" | "remove" | null;
		/** Whether the next build should have it differs from this build. */
		needsRedeploy: boolean;
		removalBlockedBy: string | null;
		/** The app owns tables. */
		ownsData: boolean;
		/** Why "Remove data" is not possible right now, or null. */
		dataCleanupBlockedBy: string | null;
		/** Removal is blocked only by the app's data: it can go with "Keep data". */
		removalBlockedUnlessDataKept: boolean;
		settingsSchema: Record<string, { type: string; label: string }>;
	})[];
};
