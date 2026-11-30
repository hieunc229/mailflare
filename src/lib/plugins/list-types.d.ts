export type CatalogPlugin = {
	id: string;
	name: string;
	description: string | null;
	version: string;
	/** A connector that is in use is never removed; a feature can be removed (its data is kept). */
	kind: "feature" | "database" | "sending" | "receiving" | "provider";
	/** A former core feature: kept by builds that cannot tell whether it is used. */
	legacy: boolean;
	requires: string[];
	capabilities: string[];
	/** For database connectors, the `DATABASE_DRIVER` it provides. */
	driver?: string;
};

export type PluginCatalog = { buildId: string; preset: string | null; included: string[]; available: CatalogPlugin[] };

export type PluginUsage = { used: boolean; reason: string | null };

export type PluginListFile = { include: string[]; app?: { known: string[]; plugins: string[] } };

export type PluginSyncStatus = {
	/** `manual`: nothing can commit the list, so changes need a redeploy by hand. */
	state: "manual" | "synced" | "failed" | "pending";
	detail: string | null;
	checkedAt: string | null;
};

export type PluginOverview = {
	buildId: string;
	sync: PluginSyncStatus;
	plugins: (CatalogPlugin & {
		inBuild: boolean;
		enabled: boolean;
		used: boolean;
		usedBecause: string | null;
		choice: "install" | "remove" | null;
		/** Whether the next build should have it differs from this build. */
		needsRedeploy: boolean;
		removalBlockedBy: string | null;
		settingsSchema: Record<string, { type: string; label: string }>;
	})[];
};
