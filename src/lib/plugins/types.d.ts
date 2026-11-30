export type PluginState = {
	enabled: boolean;
	installedVersion: string | null;
	choice: "install" | "remove" | null;
};

export type PluginSummary = {
	id: string;
	name: string;
	description: string | null;
	version: string;
	capabilities: string[];
	requires: string[];
	enabled: boolean;
	settingsSchema: Record<string, { type: string; label: string }>;
};
