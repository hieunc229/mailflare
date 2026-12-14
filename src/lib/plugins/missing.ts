import { collectChecks, runChecks } from "@/lib/system/checks";

/** What each plugin still lacks or has wrong, by plugin id: its checks that do not pass (as on Admin → System). */
export async function getMissingSettings(env: CloudflareEnv): Promise<Map<string, string[]>> {
	const missing = new Map<string, string[]>();
	const add = (id: string, message: string) => missing.set(id, [...(missing.get(id) ?? []), message]);

	const own = (await collectChecks(env)).filter((row) => row.id.startsWith(`${row.owner}:`));
	for (const row of await runChecks(own)) {
		if (row.result && row.result.status !== "ok") add(row.owner, row.result.fix ? `${row.result.message}. ${row.result.fix}` : row.result.message);
	}

	return missing;
}
