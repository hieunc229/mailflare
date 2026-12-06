import { eq } from "drizzle-orm";
import { getDb } from "@/db";
import { users } from "@/db/schema";
import { getEmailAddress } from "@/lib/email/address";
import { resolveInboundAddress } from "@/lib/email/routing";
import { getLicenseEntitlements } from "@/lib/licenses/service";

export const MAILFLARE_FORWARDED_HEADER = "X-Mailflare-Forwarded";

/** Server-only secrets the loop-guard marker can be keyed with, in order of preference. */
function markerSecret(env: CloudflareEnv): string | null {
	return env.CF_TOKEN || env.CF_API_KEY || env.INBOUND_WEBHOOK_SECRET || null;
}

async function markerMac(secret: string, message: string): Promise<string> {
	const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(`mailflare-forwarded\n${secret}`), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
	const mac = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(message));
	return Array.from(new Uint8Array(mac), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** The parts of a message a forward leaves untouched: its Message-ID and the From address. */
function markerSubject(headers: Record<string, string>): string {
	const header = (name: string) => Object.entries(headers).find(([key]) => key.toLowerCase() === name)?.[1] ?? "";
	return `${header("message-id").trim()}\n${getEmailAddress(header("from")).toLowerCase()}`;
}

/**
 * The loop-guard marker added to mail we forward: an HMAC, keyed with a server secret, over the message's
 * Message-ID and From address. Whoever receives a forward cannot copy the marker onto mail of their own to
 * switch forwarding off. It is not bound to a recipient, so a forward that comes back through another mailbox
 * or an outside server is still recognised. Without any server secret it falls back to the unsigned "1".
 */
export async function forwardedMarker(env: CloudflareEnv, headers: Record<string, string>): Promise<string> {
	const secret = markerSecret(env);
	return secret ? `v2.${await markerMac(secret, markerSubject(headers))}` : "1";
}

export async function isForwardedMarkerValid(env: CloudflareEnv, value: string | null | undefined, headers: Record<string, string>): Promise<boolean> {
	if (!value) return false;
	const secret = markerSecret(env);
	if (!secret) return value === "1";
	const expected = await forwardedMarker(env, headers);
	if (value.length !== expected.length) return false;
	let diff = 0;
	for (let index = 0; index < expected.length; index += 1) diff |= expected.charCodeAt(index) ^ value.charCodeAt(index);
	return diff === 0;
}

export async function getAccountForwardingDestination(
	env: CloudflareEnv,
	recipient: string,
): Promise<string | null> {
	if (!(await getLicenseEntitlements(env)).canForwardEmail) return null;
	const db = getDb(env);
	const decision = await resolveInboundAddress(db, recipient);
	if (!decision?.mailbox) return null;
	const [account] = await db
		.select({ forwardingEmail: users.forwardingEmail, disabled: users.disabled, deletedAt: users.deletedAt })
		.from(users)
		.where(eq(users.id, decision.mailbox.userId))
		.limit(1);
	// A disabled or deleted account keeps receiving, but nothing leaves for an outside address.
	if (!account || account.disabled || account.deletedAt) return null;
	const destination = account.forwardingEmail?.trim() ?? "";
	if (!destination || getEmailAddress(destination).toLowerCase() === getEmailAddress(recipient).toLowerCase()) {
		return null;
	}
	return destination;
}
