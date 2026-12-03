import type { MigrationResult } from "./types";

const inFlight = new WeakMap<D1Database, Promise<MigrationResult>>();

/** Waiting requests share the local runner without borrowing connections to wait on the database lock. */
export async function runOneMigrationAtATime(db: D1Database, run: () => Promise<MigrationResult>): Promise<MigrationResult> {
	const running = inFlight.get(db);
	if (running) return { ...await running, applied: [] };

	const pending = run();
	inFlight.set(db, pending);
	try {
		return await pending;
	} finally {
		inFlight.delete(db);
	}
}
