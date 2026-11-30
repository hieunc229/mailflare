import type { PluginDefinition, PluginSettings } from "@mailflare/plugin-sdk";
import { openSecret, sealSecret } from "./secrets";
import { createPluginStorage } from "./storage";

const COLLECTION = "$settings";
const RECORD = "default";

/** Typed settings declared by `settingsSchema`, kept as one record of the plugin's own storage. */
export function createPluginSettings(env: CloudflareEnv, plugin: PluginDefinition): PluginSettings {
	const storage = createPluginStorage(env, plugin.id);
	const schema = plugin.settingsSchema ?? {};
	const context = (name: string) => `plugin:${plugin.id}:${name}`;
	const stored = async () => (await storage.get<Record<string, unknown>>(COLLECTION, RECORD))?.data ?? {};

	return {
		async get() {
			const values = await stored();
			const result: Record<string, unknown> = {};
			for (const [name, field] of Object.entries(schema)) {
				const value = values[name] ?? field.default;
				if (value === undefined) continue;
				result[name] = field.type === "secret" && typeof value === "string" ? await openSecret(env, value, context(name)) : value;
			}
			return result;
		},
		async set(patch) {
			const values = await stored();
			for (const [name, value] of Object.entries(patch)) {
				const field = Object.hasOwn(schema, name) ? schema[name] : undefined;
				if (!field) throw new PluginSettingsError(`Unknown setting "${name}"`);
				if (value === null) {
					delete values[name];
					continue;
				}
				const expected = field.type === "secret" ? "string" : field.type;
				if (typeof value !== expected) throw new PluginSettingsError(`Setting "${name}" must be a ${expected}`);
				values[name] = field.type === "secret" ? await sealSecret(env, value as string, context(name)) : value;
			}
			await storage.put(COLLECTION, RECORD, values);
		},
	};
}

export class PluginSettingsError extends Error {}
