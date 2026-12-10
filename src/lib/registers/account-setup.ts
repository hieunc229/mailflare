// Strict "account.setup" register: steps that must finish before a new account counts as created.
// Entries run in order. No silent timeout: a failing entry fails the whole run, and every entry
// that already finished is undone in reverse order. An entry must be safe to run twice.

export type AccountSetupEntry<Ctx> = {
	/** Package that owns the step, shown in errors and the System page. */
	owner: string
	id: string
	run: (ctx: Ctx) => Promise<void>
	/** Undo `run`. Errors here are collected, never thrown, so one bad undo cannot hide the real failure. */
	undo?: (ctx: Ctx) => Promise<void>
}

export type AccountSetupResult = {
	ok: boolean
	failed?: { owner: string; id: string; error: unknown }
	undoErrors: Array<{ owner: string; id: string; error: unknown }>
}

export async function runAccountSetup<Ctx>(entries: AccountSetupEntry<Ctx>[], ctx: Ctx): Promise<AccountSetupResult> {
	const done: AccountSetupEntry<Ctx>[] = []
	for (const entry of entries) {
		try {
			await entry.run(ctx)
			done.push(entry)
		} catch (error) {
			const undoErrors: AccountSetupResult["undoErrors"] = []
			// The failing entry may have changed things before it threw, so it is undone too.
			for (const step of [entry, ...done.slice().reverse()]) {
				if (!step.undo) continue
				try {
					await step.undo(ctx)
				} catch (undoError) {
					undoErrors.push({ owner: step.owner, id: step.id, error: undoError })
				}
			}
			return { ok: false, failed: { owner: entry.owner, id: entry.id, error }, undoErrors }
		}
	}
	return { ok: true, undoErrors: [] }
}
