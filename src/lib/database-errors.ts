/**
 * Whether any error in the chain matches: a driver error code (`code`/`errno`, as pg and
 * mysql2 set them, so wording and locale do not matter) or, failing that, a message matching
 * `pattern`. Drizzle wraps driver errors as "Failed query: …" and keeps the driver error on
 * `cause`, so checking only the outer error misses it. The patterns cover SQLite/D1,
 * PostgreSQL and MySQL wording.
 */
function errorChainMatches(error: unknown, pattern: RegExp, codes: readonly (string | number)[] = []): boolean {
	let current: unknown = error;
	const visited = new Set<unknown>();
	while (current && !visited.has(current)) {
		visited.add(current);
		if (typeof current === "object") {
			const { code, errno } = current as { code?: unknown; errno?: unknown };
			if (codes.some((c) => c === code || c === errno)) return true;
		}
		if (pattern.test(current instanceof Error ? current.message : String(current))) return true;
		if (typeof current !== "object" || !("cause" in current)) break;
		current = (current as { cause?: unknown }).cause;
	}
	return false;
}

/** The table does not exist yet, for features whose migration may not be applied. */
export function isMissingTableError(error: unknown): boolean {
	return errorChainMatches(error, /no such table|relation "[^"]+" does not exist|table '[^']+' doesn't exist/i, ["42P01", 1146, "ER_NO_SUCH_TABLE"]);
}

/** The table, index, trigger or column being created is already there. */
export function isAlreadyExistsError(error: unknown): boolean {
	return errorChainMatches(error, /already exists|duplicate (?:column|key name)/i, ["42P07", "42710", "42701", 1050, 1060, 1061, 1359, "ER_TABLE_EXISTS_ERROR", "ER_DUP_FIELDNAME", "ER_DUP_KEYNAME"]);
}

/** A column added by a migration that may not be applied yet. */
export function isMissingColumnError(error: unknown): boolean {
	return errorChainMatches(error, /no such column|has no column named|column ("[^"]+"|[\w.]+) (of relation "[^"]+" )?does not exist|unknown column/i, ["42703", 1054, "ER_BAD_FIELD_ERROR"]);
}

export function isUniqueConstraintError(error: unknown): boolean {
	return errorChainMatches(error, /UNIQUE constraint failed|duplicate key value violates unique constraint|duplicate entry/i);
}
