export type PluginState = {
	enabled: boolean;
	installedVersion: string | null;
	choice: "install" | "remove" | null;
};
