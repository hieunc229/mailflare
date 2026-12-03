import { dialectOf } from "@/db/introspect";

/**
 * `0x10000` checks every table, not only those this connection has queried; `0x02` runs ANALYZE where the
 * statistics are missing or the table has grown well past them. SQLite caps the work per index itself.
 */
const OPTIMIZE = "PRAGMA optimize=0x10002";

/**
 * Daily job, SQLite and D1 only: keeps the query planner's statistics (`sqlite_stat1`) present and current.
 *
 * A database that has never been analysed has none, and the planner then guesses that every index is about
 * equally selective. On `messages`, where a dozen indexes start with `mailbox_id`, it guesses wrong: the
 * threading lookup (`mailbox_id = ? AND thread_id = ?`) and the stored-raw lookup (`raw_r2_key = ?`) each walk
 * the whole mailbox instead of using the index made for them. On D1 that is billed per row read.
 * PostgreSQL and MySQL keep their own statistics.
 */
export async function refreshPlannerStatistics(env: CloudflareEnv): Promise<boolean> {
	if (dialectOf(env.DB) !== "sqlite") return false;
	try {
		await env.DB.prepare(OPTIMIZE).run();
		return true;
	} catch (error) {
		// A hosted SQLite that refuses the pragma (it is an optimisation, never needed for correctness) is not a failed job.
		console.warn("Query planner statistics were not refreshed", error);
		return false;
	}
}
