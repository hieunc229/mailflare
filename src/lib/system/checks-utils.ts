import type { SetupCheckResult } from "@mailflare/plugin-sdk";

export const CHECK_TIMEOUT_MS = 5000;

/** A check's answer, or a warning when it throws or takes too long. Never rejects. */
export async function timed(run: () => Promise<SetupCheckResult> | SetupCheckResult, ms: number = CHECK_TIMEOUT_MS): Promise<SetupCheckResult> {
	let timer: ReturnType<typeof setTimeout> | undefined;
	try {
		return await Promise.race([
			Promise.resolve().then(run),
			new Promise<never>((_, reject) => {
				timer = setTimeout(() => reject(new Error(`Timed out after ${ms} ms`)), ms);
			}),
		]);
	} catch (error) {
		return { status: "warning", message: `The check could not finish: ${error instanceof Error ? error.message : "unknown error"}` };
	} finally {
		clearTimeout(timer);
	}
}

const ORDER = { invalid: 0, missing: 1, warning: 2, ok: 3 } as const;

/** The worst status of a group of results. */
export function worstStatus(results: SetupCheckResult[]): SetupCheckResult["status"] {
	return results.reduce<SetupCheckResult["status"]>((worst, result) => (ORDER[result.status] < ORDER[worst] ? result.status : worst), "ok");
}
