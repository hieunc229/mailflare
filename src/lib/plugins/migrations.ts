import type { DatabaseDialect } from "@/db/dialect";
import { quoteIdentifier } from "@/db/introspect";
import { isMissingTableError } from "@/lib/database-errors";
import { plugins } from "@/plugins/generated";
import type { PluginMigrationStep } from "./migrations-types";

/*
 * Plugins that ship their own tables have their own ledger, `plugin_migrations`, so removing a plugin from a
 * build never looks like an unknown core migration. Names read `plugin:<id>/<name>` where they are shown.
 */
const CREATE: Record<DatabaseDialect, string> = {
	sqlite: "CREATE TABLE IF NOT EXISTS plugin_migrations (plugin_id TEXT NOT NULL, name TEXT NOT NULL, applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL, PRIMARY KEY (plugin_id, name))",
	postgres: "CREATE TABLE IF NOT EXISTS plugin_migrations (plugin_id VARCHAR(64) NOT NULL, name VARCHAR(191) NOT NULL, applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL, PRIMARY KEY (plugin_id, name))",
	mysql: "CREATE TABLE IF NOT EXISTS plugin_migrations (plugin_id VARCHAR(64) NOT NULL, name VARCHAR(191) NOT NULL, applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL, PRIMARY KEY (plugin_id, name))",
};

function bundled(dialect: DatabaseDialect): PluginMigrationStep[] {
	return plugins.flatMap((plugin) => (plugin.migrations?.[dialect] ?? []).map((migration) => ({ pluginId: plugin.id, ...migration })));
}

const label = (step: { pluginId: string; name: string }) => `plugin:${step.pluginId}/${step.name}`;

async function pendingSteps(db: D1Database, dialect: DatabaseDialect): Promise<PluginMigrationStep[]> {
	const steps = bundled(dialect);
	if (!steps.length) return steps;
	try {
		const result = await db.prepare(`SELECT plugin_id, name FROM ${quoteIdentifier(dialect, "plugin_migrations")}`).all<{ plugin_id: string; name: string }>();
		const applied = new Set(result.results.map((row) => label({ pluginId: row.plugin_id, name: row.name })));
		return steps.filter((step) => !applied.has(label(step)));
	} catch (error) {
		if (isMissingTableError(error)) return steps;
		throw error;
	}
}

export async function getPendingPluginMigrations(db: D1Database, dialect: DatabaseDialect): Promise<string[]> {
	return (await pendingSteps(db, dialect)).map(label);
}

export async function applyPluginMigrations(db: D1Database, dialect: DatabaseDialect): Promise<string[]> {
	const pending = await pendingSteps(db, dialect);
	if (!pending.length) return [];
	await db.prepare(CREATE[dialect]).run();
	const applied: string[] = [];
	for (const step of pending) {
		const record = db.prepare("INSERT INTO plugin_migrations (plugin_id, name) VALUES (?, ?)").bind(step.pluginId, step.name);
		const statements = step.statements.map((statement) => db.prepare(statement));
		try {
			// MySQL commits DDL implicitly; recording last retries a failed step instead of skipping it.
			if (dialect === "mysql") {
				for (const statement of statements) await statement.run();
				await record.run();
			} else await db.batch([record, ...statements]);
		} catch (error) {
			if ((await pendingSteps(db, dialect)).every((other) => label(other) !== label(step))) continue;
			throw new Error(`Migration ${label(step)} failed: ${error instanceof Error ? error.message : "Database error"}`);
		}
		applied.push(label(step));
	}
	return applied;
}
