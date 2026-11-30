export type PluginJobMessage = { kind: "plugin.job"; pluginId: string; job: string; payload: unknown };
