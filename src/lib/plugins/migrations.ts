import { moveRenamedPlugins } from "./rename";
import type { DatabaseDialect } from "@/db/dialect";
import { listTableNames, quoteIdentifier } from "@/db/introspect";
import { isAlreadyExistsError, isMissingTableError } from "@/lib/database-errors";
import generated from "@/plugins/generated-migrations.json";
import { plugins } from "@/plugins/generated";
import { switchedOffPlugins } from "./owned-tables";
import type { PluginMigrationStep } from "./migrations-types";

/*
 * Plugins that ship their own tables have their own ledger, `plugin_migrations`, so removing a plugin from a
 * build never looks like an unknown core migration. Names read `plugin:<id>/<name>` where they are shown.
 *
 * Two sources feed it: the numbered SQL files of an app that owns tables (`packages/<app>/migrations/<dialect>`,
 * bundled by the resolver into `generated-migrations.json`) and the `migrations` of a plugin definition.
 * An app's `0000_baseline` is the final DDL of its tables. The core history still creates those tables, so on
 * every install that ran core they already exist and the baseline is only recorded. After "Remove data" they are
 * gone, and the baseline creates them again.
 */
const CREATE: Record<DatabaseDialect, string> = {
	sqlite: "CREATE TABLE IF NOT EXISTS plugin_migrations (plugin_id TEXT NOT NULL, name TEXT NOT NULL, applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL, PRIMARY KEY (plugin_id, name))",
	postgres: "CREATE TABLE IF NOT EXISTS plugin_migrations (plugin_id VARCHAR(64) NOT NULL, name VARCHAR(191) NOT NULL, applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL, PRIMARY KEY (plugin_id, name))",
	mysql: "CREATE TABLE IF NOT EXISTS plugin_migrations (plugin_id VARCHAR(64) NOT NULL, name VARCHAR(191) NOT NULL, applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL, PRIMARY KEY (plugin_id, name))",
};

type GeneratedPlugin = { id: string; tables: string[]; migrations: Record<DatabaseDialect, { name: string; baseline?: boolean; statements: string[] }[]> };
const GENERATED = (generated as unknown as { plugins: GeneratedPlugin[] }).plugins;

export type MigrationOptions = {
	/** Only this plugin's steps. */
	only?: string;
	/** Steps of an app that is switched off wait until it is switched on (the default); tests may lift this. */
	includeDisabled?: boolean;
	/** Bundles to use in place of the generated ones (tests). */
	bundle?: GeneratedPlugin[];
};

type Step = PluginMigrationStep & { baseline?: boolean; tables?: string[]; app?: boolean };

function bundled(dialect: DatabaseDialect, options: MigrationOptions): Step[] {
	const apps = (options.bundle ?? GENERATED).flatMap((plugin) => plugin.migrations[dialect].map((migration): Step => ({ pluginId: plugin.id, ...migration, tables: plugin.tables, app: true })));
	const own = plugins.flatMap((plugin) => (plugin.migrations?.[dialect] ?? []).map((migration): Step => ({ pluginId: plugin.id, ...migration })));
	return [...apps, ...own].filter((step) => !options.only || step.pluginId === options.only);
}

const label = (step: { pluginId: string; name: string }) => `plugin:${step.pluginId}/${step.name}`;

async function pendingSteps(db: D1Database, dialect: DatabaseDialect, options: MigrationOptions): Promise<Step[]> {
	let steps = bundled(dialect, options);
	if (!steps.length) return steps;
	if (!options.includeDisabled) {
		const off = await switchedOffPlugins(db, dialect, [...new Set(steps.filter((step) => step.app).map((step) => step.pluginId))]);
		steps = steps.filter((step) => !(step.app && off.has(step.pluginId)));
	}
	try {
		const result = await db.prepare(`SELECT plugin_id, name FROM ${quoteIdentifier(dialect, "plugin_migrations")}`).all<{ plugin_id: string; name: string }>();
		const applied = new Set(result.results.map((row) => label({ pluginId: row.plugin_id, name: row.name })));
		return steps.filter((step) => !applied.has(label(step)));
	} catch (error) {
		if (isMissingTableError(error)) return steps;
		throw error;
	}
}

export async function getPendingPluginMigrations(db: D1Database, dialect: DatabaseDialect, options: MigrationOptions = {}): Promise<string[]> {
	return (await pendingSteps(db, dialect, options)).map(label);
}

/** Table names a list of statements creates. */
function createdTables(statements: string[]): Set<string> {
	const names = new Set<string>();
	for (const statement of statements) {
		const match = /^(?:\s*--[^\n]*\n)*\s*CREATE TABLE (?:IF NOT EXISTS )?[`"]?(\w+)[`"]?/i.exec(statement);
		if (match) names.add(match[1]);
	}
	return names;
}

/** What the baseline of an app has to do right now: nothing but record, everything, or fill in what is missing. */
async function baselineMode(db: D1Database, step: Step): Promise<"record" | "run" | "repair"> {
	if (!step.baseline || !step.tables?.length) return "run";
	const existing = await listTableNames(db);
	// Only the tables this baseline creates count: a table added by a later numbered file is not its business.
	const created = createdTables(step.statements);
	const own = step.tables.filter((table) => created.has(table));
	if (!own.length) return "run";
	const present = own.filter((table) => existing.has(table)).length;
	return present === own.length ? "record" : present === 0 ? "run" : "repair";
}

export async function applyPluginMigrations(db: D1Database, dialect: DatabaseDialect, options: MigrationOptions = {}): Promise<string[]> {
	// A plugin that changed its id keeps its ledger: moved first, so its migrations do not run again.
	await moveRenamedPlugins(db);
	const pending = await pendingSteps(db, dialect, options);
	if (!pending.length) return [];
	await db.prepare(CREATE[dialect]).run();
	const applied: string[] = [];
	for (const step of pending) {
		const record = db.prepare("INSERT INTO plugin_migrations (plugin_id, name) VALUES (?, ?)").bind(step.pluginId, step.name);
		const mode = await baselineMode(db, step);
		const statements = mode === "record" ? [] : step.statements.map((statement) => db.prepare(statement));
		try {
			if (mode === "repair") {
				// Some tables are there and some are not (an interrupted clean-up): create what is missing.
				for (const statement of statements) await statement.run().catch((error) => { if (!isAlreadyExistsError(error)) throw error; });
				await record.run();
			} else if (dialect === "mysql") {
				// MySQL commits DDL implicitly; recording last retries a failed step instead of skipping it.
				for (const statement of statements) await statement.run();
				await record.run();
			} else await db.batch([record, ...statements]);
		} catch (error) {
			if ((await pendingSteps(db, dialect, options)).every((other) => label(other) !== label(step))) continue;
			throw new Error(`Migration ${label(step)} failed: ${error instanceof Error ? error.message : "Database error"}`);
		}
		applied.push(label(step));
	}
	return applied;
}
