export type PluginState = {
	enabled: boolean;
	installedVersion: string | null;
	choice: "install" | "remove" | null;
	/** Why the plugin is off although the admin left it on: its settings are incomplete. */
	blocked?: string;
};
