import { isEmailAppOn } from "@/lib/apps/mail-app";
import { listCleanupFailures } from "@/lib/apps/registers";
import type { SetupCheckResult } from "@mailflare/plugin-sdk";
import { ne } from "drizzle-orm";
import { getDb } from "@/db";
import { createMailHost } from "@/lib/mail-connectors/host";
import { mailConnectors } from "@/plugins/generated-mail";
import { domains } from "@/db/schema";
import { getMigrationStatus } from "@/lib/migrations/service";
import { pluginContext } from "@/lib/plugins/context";
import { getPluginStates, isEnabledIn } from "@/lib/plugins/state";
import { catalog } from "@/lib/plugins/sync";
import { addressProblems, takenAddresses } from "@/lib/plugins/releases-utils";
import { buildPlugins } from "@/lib/plugins/host";
import { getSetupRequirementChecks } from "@/lib/setup/configuration";
import { pickConfiguredSystemSender, pickSystemSender } from "@/lib/email/system-mail";
import { timed } from "./checks-utils";
import type { CheckRow } from "./types";

const ok = (message: string): SetupCheckResult => ({ status: "ok", message });

/** The system's own entries in the setup checks register. Each is read only and time limited. */
async function systemChecks(env: CloudflareEnv): Promise<CheckRow[]> {
	const rows: CheckRow[] = [];
	const add = (id: string, title: string, owner: string, run: () => Promise<SetupCheckResult>) => rows.push({ id, title, owner, result: null, run });

	// What the first-run page checks: the database, storage and credentials the runtime needs.
	for (const check of getSetupRequirementChecks(env)) {
		add(`setup:${check.key}`, check.key, "system", async () => (check.configured ? ok("Configured") : { status: "missing", message: check.message, fix: check.message }));
	}
	add("migrations", "Migrations applied", "system", async () => {
		const status = await getMigrationStatus(env.DB);
		if (status.pending.length) return { status: "warning", message: `${status.pending.length} migration${status.pending.length === 1 ? "" : "s"} waiting`, fix: "Apply them from Admin -> Overview." };
		return ok("Up to date");
	});
	add("system-mail", "System mail sender", "system", async () => {
		if (await pickConfiguredSystemSender(env)) return ok("Reset mail is sent from SYSTEM_EMAIL_FROM (or a per-provider variable)");
		if (await pickSystemSender(env)) {
			return { status: "warning", message: "No sender is configured, so Mailflare guesses one (the first administrator's mailbox, else no-reply@)", fix: "Set SYSTEM_EMAIL_FROM to an address on a domain that sends, for example no-reply@example.com." };
		}
		const emailOff = !(await isEmailAppOn(env));
		return { status: "missing", message: emailOff ? "The Email app is off and SYSTEM_EMAIL_FROM is not set (or its domain cannot send), so password reset emails are not delivered" : "Nothing can send system mail, so password reset emails are not delivered", fix: emailOff ? "Set SYSTEM_EMAIL_FROM to an address on a domain that sends. With the Email app off there are no mailboxes to send from. Until then an administrator resets passwords by hand." : "Turn on sending for a domain, then set SYSTEM_EMAIL_FROM. Until then an administrator resets passwords by hand." };
	});
	add("account-cleanup", "Apps cleaned up after account changes", "system", async () => {
		const failures = await listCleanupFailures(env);
		if (!failures.length) return ok("Nothing failed in the last 30 days");
		const first = failures[0];
		return { status: "warning", message: `${failures.length} cleanup step${failures.length === 1 ? "" : "s"} failed after an account was deleted or transferred. Latest: ${first.owner} / ${first.entry} (${first.event}): ${first.message}`, fix: "The account itself was handled. Look at that app's logs; stored files it owned may need removing by hand." };
	});
	add("app-addresses", "App addresses are free", "system", async () => {
		// Apps in the build passed this check when it was built; this reports the ones waiting to be installed.
		const taken = takenAddresses(catalog);
		const built = new Set(catalog.included);
		const clashes = catalog.available.filter((plugin) => plugin.app && !built.has(plugin.id)).flatMap((plugin) => addressProblems(plugin, taken).map((problem) => `${plugin.name}: ${problem}`));
		if (!clashes.length) return ok("Every app has its own address");
		return { status: "warning", message: `${clashes.length === 1 ? "An app" : "Some apps"} cannot be installed: ${clashes.join("; ")}`, fix: "The app that is already installed keeps the address. Change the address in the new app's package.json (mailflare.app) and release it again, or remove the app that uses it." };
	});
	add("email-domain-sends", "A domain can send", "app-email", async () => {
		const sending = await getDb(env).select({ id: domains.id }).from(domains).where(ne(domains.sendingProvider, "none")).limit(1);
		return sending.length ? ok("At least one domain sends") : { status: "warning", message: "No domain sends mail yet", fix: "Choose a sending provider on a domain's page." };
	});
	return rows;
}

/** The system's entries plus every enabled plugin's. Each result is filled in by `runChecks`. */
export async function collectChecks(env: CloudflareEnv): Promise<CheckRow[]> {
	const states = await getPluginStates(env);
	const rows = await systemChecks(env);
	for (const plugin of buildPlugins()) {
		// Off because of its settings: its checks are what says why.
		if (!isEnabledIn(states, plugin.id) && !states.get(plugin.id)?.blocked) continue;
		for (const check of plugin.registers?.["setup.checks"] ?? []) {
			rows.push({ id: `${plugin.id}:${check.id}`, title: check.title, owner: plugin.id, result: null, run: async () => check.run(pluginContext(env, plugin)) });
		}
	}
	addConnectorChecks(env, rows, states);
	return rows;
}

/**
 * Whether each mail provider in the build can be configured, from variables or saved keys. One with its own check
 * that already fails has said it.
 */
function addConnectorChecks(env: CloudflareEnv, rows: CheckRow[], states: Awaited<ReturnType<typeof getPluginStates>>): void {
	for (const connector of mailConnectors) {
		const owner = `email-${connector.provider}`;
		if (!isEnabledIn(states, owner)) continue;
		const own = rows.filter((row) => row.owner === owner);
		rows.push({
			id: `${owner}:configure`,
			title: "Provider settings",
			owner,
			result: null,
			run: async () => {
				for (const row of own) if ((await timed(row.run)).status !== "ok") return ok("See above");
				try {
					await connector.configure(createMailHost(env, connector));
					return ok("Configured");
				} catch (error) {
					const partly = connector.env.some((name) => !!(env as unknown as Record<string, unknown>)[name]);
					return { status: partly ? "invalid" : "missing", message: error instanceof Error ? error.message : "Not configured" };
				}
			},
		});
	}
}

/** Runs every check once, each with its own time limit; a throwing or slow check says so instead of stopping the rest. */
export async function runChecks(rows: CheckRow[]): Promise<CheckRow[]> {
	return Promise.all(rows.map(async (row) => ({ ...row, result: await timed(row.run) })));
}
