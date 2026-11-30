import { isMissingColumnError, isMissingTableError } from "@/lib/database-errors";
import type { CatalogPlugin, PluginUsage } from "./list-types";

/**
 * Core's usage check of every former core feature (implementations/PLUGINS.md §10.3). A detector answers why the
 * feature is in use, or null. Queries are read only and bounded; a missing table or column means not used.
 */
export type UsageDetector = (env: CloudflareEnv) => Promise<string | null>;

export const usageDetectors: Record<string, UsageDetector> = {};

export async function detectUsage(env: CloudflareEnv, available: CatalogPlugin[], detectors: Record<string, UsageDetector> = usageDetectors): Promise<Map<string, PluginUsage>> {
	const entries = await Promise.all(available.map(async (plugin): Promise<[string, PluginUsage]> => {
		const detector = detectors[plugin.id];
		if (!detector) return [plugin.id, { used: false, reason: null }];
		try {
			const reason = await detector(env);
			return [plugin.id, { used: reason !== null, reason }];
		} catch (error) {
			if (isMissingTableError(error) || isMissingColumnError(error)) return [plugin.id, { used: false, reason: null }];
			console.error(`Usage check for plugin ${plugin.id} failed`, error);
			// Unsure means keep.
			return [plugin.id, { used: true, reason: "Its usage could not be checked" }];
		}
	}));
	return new Map(entries);
}
