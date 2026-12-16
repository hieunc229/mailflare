/** The Mailflare plugin SDK. Server safe: UI lives in `./ui`, so server code never reaches the browser. */
import type { DatabaseDriverConnector, PluginDefinition } from "./types";

export type * from "./types";
export { isMissingTableError, isUniqueConstraintError } from "../../lib/database-errors";
// What a database connector plugin needs to turn its library into an executor.
export { lazyExecutor, normalizeParam, numberPlaceholders, toObjects } from "../../db/drivers/types";

/** Checks the parts of a definition that would otherwise only fail at runtime. */
export function definePlugin(plugin: PluginDefinition): PluginDefinition {
	if (!/^[a-z][a-z0-9-]{1,40}$/.test(plugin.id)) throw new Error(`Invalid plugin id "${plugin.id}"`);
	if (plugin.hooks?.["email:beforeDeliver"] && !plugin.capabilities.includes("email:transformHtml")) {
		throw new Error(`Plugin ${plugin.id}: email:beforeDeliver needs the email:transformHtml capability`);
	}
	return plugin;
}

/**
 * A database connector: the library behind one `DATABASE_DRIVER`. Mailflare keeps the dialect logic and loads
 * the library only when that driver is in use.
 */
export function defineDatabaseDriver(connector: DatabaseDriverConnector): DatabaseDriverConnector {
	return connector;
}
