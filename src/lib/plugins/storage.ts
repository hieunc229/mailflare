import { and, desc, eq } from "drizzle-orm";
import type { PluginRecord, PluginStorage } from "@mailflare/plugin-sdk";
import { getDb } from "@/db";
import { pluginRecords } from "@/db/schema";

const MAX_LIST = 500;
const MAX_DATA_BYTES = 256 * 1024;
const NAME = /^[\w$.-]{1,40}$/;
const RECORD_ID = /^[\w$.@:+-]{1,100}$/;

function recordKey(pluginId: string, collection: string, id: string): string {
	if (!NAME.test(collection)) throw new Error(`Invalid collection name "${collection}"`);
	if (!RECORD_ID.test(id)) throw new Error(`Invalid record id "${id}"`);
	return `${pluginId}/${collection}/${id}`;
}

const toRecord = <T,>(row: typeof pluginRecords.$inferSelect): PluginRecord<T> => ({
	id: row.recordId,
	data: JSON.parse(row.data) as T,
	key: row.indexKey,
	sort: row.sortValue,
});

/** Generic storage scoped to one plugin: every query carries the plugin id. */
export function createPluginStorage(env: CloudflareEnv, pluginId: string): PluginStorage {
	return {
		async get<T>(collection: string, id: string) {
			const [row] = await getDb(env).select().from(pluginRecords).where(eq(pluginRecords.id, recordKey(pluginId, collection, id))).limit(1);
			return row ? toRecord<T>(row) : null;
		},
		async put(collection, id, data, index) {
			const json = JSON.stringify(data);
			if (json === undefined || new TextEncoder().encode(json).length > MAX_DATA_BYTES) throw new Error("A plugin record must be JSON of at most 256 KiB");
			const set = { data: json, indexKey: index?.key ?? null, sortValue: index?.sort ?? null, updatedAt: new Date() };
			await getDb(env)
				.insert(pluginRecords)
				.values({ id: recordKey(pluginId, collection, id), pluginId, collection, recordId: id, ...set })
				.onConflictDoUpdate({ target: pluginRecords.id, set });
		},
		async delete(collection, id) {
			await getDb(env).delete(pluginRecords).where(eq(pluginRecords.id, recordKey(pluginId, collection, id)));
		},
		async list<T>(collection: string, options?: { key?: string; limit?: number }) {
			const rows = await getDb(env)
				.select()
				.from(pluginRecords)
				.where(and(eq(pluginRecords.pluginId, pluginId), eq(pluginRecords.collection, collection), options?.key === undefined ? undefined : eq(pluginRecords.indexKey, options.key)))
				.orderBy(desc(pluginRecords.sortValue))
				.limit(Math.min(Math.max(options?.limit ?? MAX_LIST, 1), MAX_LIST));
			return rows.map((row) => toRecord<T>(row));
		},
	};
}
