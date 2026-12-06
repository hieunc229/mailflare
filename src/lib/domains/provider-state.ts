import { eq } from "drizzle-orm";
import { getDb } from "@/db";
import { domainProviderStates } from "@/db/schema";
import type { DomainRow } from "@/lib/domains/types";
import type { ProviderStateKind, ProviderStateOptions, SavedProviderStates } from "@/lib/domains/provider-state-types";

/** A saved answer stops counting once the zone or a provider changes. */
const settingsOf = (domain: DomainRow) => `${domain.zoneId}:${domain.receivingProvider}:${domain.sendingProvider}`;

/**
 * The saved answer for a domain, asking the provider only when there is none, it is for other settings, or the
 * caller asks to recheck. A null answer means "could not tell" and is never saved; a failed load saves nothing.
 * Before the migration every call asks the provider.
 */
export async function readProviderState<T>(env: CloudflareEnv, domain: DomainRow, kind: ProviderStateKind, load: () => Promise<T>, options: ProviderStateOptions = {}): Promise<T> {
	if (!options.recheck) {
		try {
			const [row] = await getDb(env).select({ value: domainProviderStates.value }).from(domainProviderStates)
				.where(eq(domainProviderStates.id, `${domain.id}:${kind}`)).limit(1);
			if (row) {
				const saved = JSON.parse(row.value) as { settings: string; value: T };
				if (saved.settings === settingsOf(domain)) return saved.value;
			}
		} catch (error) {
			console.warn("Failed to read a saved provider state", error);
		}
	}
	const value = await load();
	if (value !== null) await saveProviderState(env, domain, kind, value);
	return value;
}

export async function saveProviderState(env: CloudflareEnv, domain: DomainRow, kind: ProviderStateKind, value: unknown): Promise<void> {
	const values = { domainId: domain.id, value: JSON.stringify({ settings: settingsOf(domain), value }), checkedAt: new Date() };
	try {
		await getDb(env).insert(domainProviderStates).values({ id: `${domain.id}:${kind}`, ...values })
			.onConflictDoUpdate({ target: domainProviderStates.id, set: values });
	} catch (error) {
		console.warn("Failed to save a provider state", error);
	}
}

/** Every saved answer still valid for the domain's settings, without asking any provider. */
export async function readSavedProviderStates(env: CloudflareEnv, domain: DomainRow): Promise<SavedProviderStates> {
	const states: SavedProviderStates = {};
	try {
		const rows = await getDb(env).select({ id: domainProviderStates.id, value: domainProviderStates.value }).from(domainProviderStates)
			.where(eq(domainProviderStates.domainId, domain.id));
		for (const row of rows) {
			const saved = JSON.parse(row.value) as { settings: string; value: unknown };
			if (saved.settings === settingsOf(domain)) states[row.id.slice(domain.id.length + 1) as ProviderStateKind] = saved.value;
		}
	} catch (error) {
		console.warn("Failed to read saved provider states", error);
	}
	return states;
}

/** Forgets saved answers after a change: one domain's, or every domain's when shared credentials changed. */
export async function clearProviderStates(env: CloudflareEnv, domainId?: string): Promise<void> {
	try {
		await getDb(env).delete(domainProviderStates).where(domainId ? eq(domainProviderStates.domainId, domainId) : undefined);
	} catch (error) {
		console.warn("Failed to clear saved provider states", error);
	}
}
