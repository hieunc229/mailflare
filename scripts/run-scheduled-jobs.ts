/**
 * Runs every scheduled job once, frequent and daily, against the database in DATA_DIR and reports which failed.
 * Used to prove the rest of Mailflare keeps running after an app's data was removed.
 *   DATA_DIR=./data node scripts/run-ts.mjs scripts/run-scheduled-jobs.ts
 */
import { createNodeRuntime } from "../server/runtime/env";
import { dailyJobs, frequentJobs } from "@/lib/scheduled/jobs";

const runtime = createNodeRuntime();
(globalThis as unknown as { __mailflareNodeEnv: unknown }).__mailflareNodeEnv = runtime.env;
const env = runtime.env as unknown as CloudflareEnv;
const now = new Date();
let failures = 0;
for (const job of [...frequentJobs(env, now), ...dailyJobs(env, now)]) {
	try {
		await job.run();
		console.log(`ok   ${job.name}`);
	} catch (error) {
		failures += 1;
		console.log(`FAIL ${job.name}: ${error instanceof Error ? error.message : error}`);
	}
}
process.exit(failures ? 1 : 0);
