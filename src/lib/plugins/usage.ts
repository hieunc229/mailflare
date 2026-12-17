import { eq, gte, isNotNull, or } from "drizzle-orm";
import { getDb } from "@/db";
import { isExternalDatabase } from "@/db/external";
import { appSettings, bookingEvents, calendarEvents, contacts, davCollections, domains, domainTrackingHosts, driveItems, driveShares, mailboxes, messageTracking, userComposePreferences } from "@/db/schema";
import { isMissingColumnError, isMissingTableError } from "@/lib/database-errors";
import { isOffWorkers } from "@/lib/runtime";
import { activeStorage } from "@/lib/storage/active";
import type { CatalogPlugin, PluginUsage } from "./list-types";

/**
 * Core's usage check of every former core feature (implementations/PLUGINS.md §10.3). A detector answers why the
 * feature is in use, or null. Queries are read only and bounded; a missing table or column means not used.
 */
export type UsageDetector = (env: CloudflareEnv) => Promise<string | null>;

/** A database connector is in use when it is what this installation runs on. */
const databaseUsage = (driver: string): UsageDetector => async (env) =>
	isExternalDatabase(env.DB) && env.DB.config.driver === driver ? "This installation's database uses it" : null;

/** How far back sends with a pixel still count as using read receipts. */
const TRACKING_WINDOW_MS = 180 * 24 * 60 * 60 * 1000;

async function found(query: () => Promise<unknown[]>): Promise<boolean> {
	try {
		return (await query()).length > 0;
	} catch (error) {
		// Each table came with its own migration.
		if (isMissingTableError(error) || isMissingColumnError(error)) return false;
		throw error;
	}
}

/** A provider is in use while a domain names it or its credentials are set. */
const providerUsage = (provider: string, variables: string[], settings: (keyof typeof appSettings.$inferSelect)[]): UsageDetector => async (env) => {
	const db = getDb(env);
	if (await found(() => db.select({ id: domains.id }).from(domains).where(or(eq(domains.sendingProvider, provider), eq(domains.receivingProvider, provider))).limit(1))) return "A domain sends or receives through it";
	if (variables.some((name) => !!(env as unknown as Record<string, string | undefined>)[name]?.trim())) return "Its credentials are set in the environment";
	for (const setting of settings) {
		if (await found(() => db.select({ id: appSettings.id }).from(appSettings).where(isNotNull(appSettings[setting])).limit(1))) return "Its credentials are saved";
	}
	return null;
};

/**
 * What removing an app would affect, for the admin: stored records and public links. An app is never dropped by
 * these answers (the build keeps every app until an admin removes it); they only block or explain a removal.
 */
const appUsage = (checks: [string, (env: CloudflareEnv) => Promise<boolean>][]): UsageDetector => async (env) => {
	for (const [reason, check] of checks) {
		try {
			if (await check(env)) return reason;
		} catch (error) {
			if (!isMissingTableError(error) && !isMissingColumnError(error)) throw error;
		}
	}
	return null;
};

export const usageDetectors: Record<string, UsageDetector> = {
	"app-email": appUsage([["Mailboxes exist", async (env) => (await getDb(env).select({ id: mailboxes.id }).from(mailboxes).limit(1)).length > 0]]),
	"app-calendar": appUsage([
		["The calendar has events", async (env) => (await getDb(env).select({ id: calendarEvents.id }).from(calendarEvents).limit(1)).length > 0],
		["A calendar is synced to a phone or computer", async (env) => (await getDb(env).select({ id: davCollections.id }).from(davCollections).limit(1)).length > 0],
	]),
	"app-booking": appUsage([["Booking links exist and may be shared", async (env) => (await getDb(env).select({ id: bookingEvents.id }).from(bookingEvents).limit(1)).length > 0]]),
	"app-drive": appUsage([
		["Drive holds files", async (env) => (await getDb(env).select({ id: driveItems.id }).from(driveItems).limit(1)).length > 0],
		["Drive has shared links", async (env) => (await getDb(env).select({ id: driveShares.id }).from(driveShares).limit(1)).length > 0],
	]),
	"app-contacts": appUsage([["The address book has contacts", async (env) => (await getDb(env).select({ id: contacts.id }).from(contacts).limit(1)).length > 0]]),
	// Domains send and receive through the platform unless they chose another provider; the self-hosted server's SMTP counts too.
	"email-cloudflare": providerUsage("cloudflare", [], []),
	// The R2 binding holds the objects of a Worker unless an S3-compatible bucket is configured.
	"storage-r2": async (env) => { const choice = activeStorage(env); return choice.source === "platform" && choice.provider === "r2" ? "Objects are stored in the R2 bucket" : null; },
	// Every database that is not an external one runs through the D1 connector.
	"db-d1": async (env) => (isExternalDatabase(env.DB) ? null : "This installation's database is D1 or a SQLite file"),
	"email-resend": providerUsage("resend", ["RESEND_API_KEY"], ["resendApiKey"]),
	"email-smtp": providerUsage("smtp", ["SMTP_HOST"], []),
	"email-imap": providerUsage("imap", ["IMAP_HOST"], []),
	"email-ses": providerUsage("ses", ["AWS_ACCESS_KEY_ID"], ["awsConfig", "sesReceiving"]),
	"email-tracking": async (env) => {
		const db = getDb(env);
		const since = new Date(Date.now() - TRACKING_WINDOW_MS);
		if (await found(() => db.select({ id: messageTracking.token }).from(messageTracking).where(gte(messageTracking.createdAt, since)).limit(1))) return "Mail was sent with read receipts";
		if (await found(() => db.select({ id: domainTrackingHosts.domainId }).from(domainTrackingHosts).limit(1))) return "A domain has a read-receipt address";
		if (await found(() => db.select({ id: userComposePreferences.userId }).from(userComposePreferences).where(eq(userComposePreferences.trackOpensDefault, true)).limit(1))) return "Someone has read receipts on by default";
		return null;
	},
};

export async function detectUsage(env: CloudflareEnv, available: CatalogPlugin[], detectors: Record<string, UsageDetector> = usageDetectors): Promise<Map<string, PluginUsage>> {
	const entries = await Promise.all(available.map(async (plugin): Promise<[string, PluginUsage]> => {
		// A connector plugin without its own detector is in use while a domain names its provider.
		const detector = plugin.driver ? databaseUsage(plugin.driver) : detectors[plugin.id] ?? (plugin.oldNames ?? []).map((old) => detectors[old]).find(Boolean) ?? (plugin.provider ? providerUsage(plugin.provider, [], []) : undefined);
		if (!detector) return [plugin.id, { used: false, reason: null }];
		try {
			const reason = await detector(env);
			return [plugin.id, { used: reason !== null, reason }];
		} catch (error) {
			if (isMissingTableError(error) || isMissingColumnError(error)) return [plugin.id, { used: false, reason: null }];
			console.error(`Usage check for plugin ${plugin.id} failed`, error);
			// Unsure means keep.
			return [plugin.id, { used: true, reason: "Its usage could not be checked" }];
		}
	}));
	return new Map(entries);
}
