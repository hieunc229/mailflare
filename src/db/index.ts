import type { DrizzleD1Database } from "drizzle-orm/d1";
import { d1Connector } from "@/lib/platform/registry";
import { schema } from "@/db/schema";
import { isExternalDatabase } from "./external";

export type AppDatabase = DrizzleD1Database<typeof schema>;

/** The D1 adapter comes from the D1 connector, which the build must include. */
function createD1Db(d1: D1Database): AppDatabase {
	return d1Connector().createDrizzle(d1, schema) as AppDatabase;
}

/**
 * The drizzle instance for `env.DB`. That is the D1 binding by default; when `DATABASE_URL` selects another
 * database `env.DB` is an external database (see `withDatabase`) that builds its own dialect's instance.
 * Everything is typed as SQLite, the dialect the app is written against (see compat.ts).
 */
export function createDb(d1: D1Database): AppDatabase {
	if (isExternalDatabase(d1)) return d1.createDrizzle(schema as never) as AppDatabase;
	return createD1Db(d1);
}

export function getDb(env: Pick<CloudflareEnv, "DB">) {
	if (!env.DB) {
		throw new Error("No database binding configured");
	}
	return createDb(env.DB);
}

export { schema };
