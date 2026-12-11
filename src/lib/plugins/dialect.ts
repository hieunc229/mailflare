import type { DatabaseDialect } from "@/db/dialect";
import { isExternalDatabase } from "@/db/external";

export function migrationDialect(db: D1Database): DatabaseDialect {
	return isExternalDatabase(db) ? db.config.dialect : "sqlite";
}
