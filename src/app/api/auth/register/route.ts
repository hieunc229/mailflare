import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { getEnv } from "@/lib/cloudflare";
import { getDb } from "@/db";
import { setDefaultPromotions } from "@/lib/promotions/settings";
import { mailboxes, users } from "@/db/schema";
import { hashPassword, PASSWORDLESS_PASSWORD_HASH } from "@/lib/auth/password";
import { hasAdminAccount } from "@/lib/auth/setup";
import { SESSION_COOKIE } from "@/lib/auth/session";
import { createEnrollmentGrant, SETUP_COOKIE } from "@/lib/auth/webauthn/grants";
import { newId } from "@/lib/ids";
import { firstRunRegisterSchema } from "@/lib/validators";
import { addDomainForUser } from "@/lib/domains/service";
import { rollbackDomainProvisioning } from "@/lib/domains/rollback";
import type { DomainProvisioningChanges } from "@/lib/domains/types";
import { ensureEmailRoutingRuleToWorker } from "@/lib/cloudflare-api";
import { ensureMailboxDomainRouting } from "@/lib/mailboxes/domain-addresses";
import { readJsonBody } from "@/lib/http/request";
import { RequestBodyTooLargeError } from "@/lib/http/errors";
import { verifyTurnstileToken } from "@/lib/auth/turnstile";
import { getDomainProvisioningError } from "@/lib/domains/errors";
import { runAccountSetup } from "@/lib/registers/account-setup";
import { isAppAvailable } from "@/lib/apps/availability";
import { ensureBookingUsername } from "@/lib/booking/username";

export async function POST(request: Request) {
	const env = getEnv();
	const db = getDb(env);
	if (await hasAdminAccount(env)) {
		return NextResponse.json({ error: "Registration is closed after the first account is created" }, { status: 403 });
	}

	let body: unknown;
	try {
		body = await readJsonBody(request, 16 * 1024);
	} catch (error) {
		const status = error instanceof RequestBodyTooLargeError ? 413 : 400;
		return NextResponse.json({ error: "Invalid registration request" }, { status });
	}
	const firstRunParsed = firstRunRegisterSchema.safeParse(body);
	if (!firstRunParsed.success) {
		return NextResponse.json({ error: firstRunParsed.error.flatten() }, { status: 400 });
	}
	if (!(await verifyTurnstileToken(env, request, (body as Record<string, unknown>).turnstileToken))) {
		return NextResponse.json({ error: "Verification failed. Please try again." }, { status: 400 });
	}

	const domainName = firstRunParsed.data.domain.toLowerCase().trim();
	const username = firstRunParsed.data.username.toLowerCase().trim();
	const email = `${username}@${domainName}`;
	const password = firstRunParsed.data.password;
	const usePasskey = !!firstRunParsed.data.usePasskey;
	const name = firstRunParsed.data.name || username;

	const [existing] = await db.select().from(users).where(eq(users.email, email)).limit(1);
	if (existing) {
		return NextResponse.json({ error: "Email already registered" }, { status: 409 });
	}

	const userId = newId("usr");
	await db.insert(users).values({
		id: userId,
		// Opening a message must not tell the sender; the column default predates this and stays "allow".
		remoteContentMode: "ask",
		email,
		resetEmail: firstRunParsed.data.resetEmail,
		passwordHash: usePasskey ? PASSWORDLESS_PASSWORD_HASH : hashPassword(password!),
		name,
		role: "admin",
		isPrimaryAdmin: true,
	});

	// Create the setup grant before touching DNS. If it cannot be written, the
	// account has no usable sign-in method and registration is already closed,
	// so remove it rather than leaving an unreachable administrator behind.
	let setupToken: string | null = null;
	if (usePasskey) {
		try {
			setupToken = await createEnrollmentGrant(env, { userId, kind: "setup" });
		} catch (error) {
			console.error("Could not create the first-run passkey setup grant", error);
			await db.delete(users).where(eq(users.id, userId)).catch(() => undefined);
			return NextResponse.json({ error: "Could not start passkey setup. Try again.", code: "passkey_unavailable" }, { status: 500 });
		}
	}

	// Tracks what the attempt changed on the Cloudflare zone so a failure can undo
	// precisely that. The DB is not a reliable source for this: the same errors that
	// abort registration (an unmigrated schema, a dead D1 binding) also stop the
	// domain row from ever being written, which is exactly when the orphaned zone
	// config would go unnoticed.
	const state: { changes: DomainProvisioningChanges | null; domain?: Awaited<ReturnType<typeof addDomainForUser>>["domain"] } = { changes: null };
	const setup = await runAccountSetup(
		[
			{
				owner: "app-booking",
				id: "booking-username",
				run: async () => {
					await ensureBookingUsername(env, userId, email);
				},
			},
			{
				owner: "core",
				id: "domain",
				run: async () => {
					const added = await addDomainForUser(env, userId, domainName, {
						enableRouting: true,
						enableSending: firstRunParsed.data.enableSending ?? true,
						replaceMxRecords: firstRunParsed.data.replaceMxRecords,
						skipDns: firstRunParsed.data.skipDns,
					});
					state.changes = added.changes;
					state.domain = added.domain;
				},
				undo: async () => {
					if (state.changes) await rollbackDomainProvisioning(env, state.changes);
				},
			},
			{
				owner: "app-email",
				id: "personal-mailbox",
				run: async () => {
					// With the Email app off the account has no mailbox, and that is not an error.
					if (!(await isAppAvailable(env, "app-email"))) return;
					const domain = state.domain!;
					// No Worker route where this installation cannot receive through Cloudflare.
					if (domain.receivingProvider !== "none") {
						await ensureEmailRoutingRuleToWorker(env, domain.zoneId, email);
						state.changes!.createdAddressRules.push(email);
					}
					const mailboxId = newId("mbx");
					await db.insert(mailboxes).values({
						id: mailboxId,
						userId,
						domainId: domain.id,
						localPart: username,
						displayName: name,
					});
					await setDefaultPromotions(db, mailboxId);
					await ensureMailboxDomainRouting(env, db, { id: mailboxId, domainId: domain.id, localPart: username, useAllDomains: true });
				},
			},
		],
		state,
	);
	if (!setup.ok) {
		try {
			// The domain row cascades with the user.
			await db.delete(users).where(eq(users.id, userId));
		} catch (cleanupError) {
			console.warn("Failed to remove the partial user after registration failure", cleanupError);
		}
		const failure = getDomainProvisioningError(setup.failed!.error, "Domain setup failed", 502);
		return NextResponse.json(
			{ error: failure.message, code: failure.code },
			{ status: failure.status },
		);
	}

	// A passkey-only first account has no password, so it gets a one-time link
	// that can only enrol a passkey. A session is issued after that succeeds.
	const response = NextResponse.json({
		ok: true,
		redirect: setupToken ? "/setup/passkey" : "/login",
		...(setupToken ? { requiresPasskeySetup: true } : {}),
	});
	response.headers.set("Cache-Control", "no-store");
	if (setupToken) {
		response.cookies.set(SETUP_COOKIE, setupToken, {
			httpOnly: true,
			secure: process.env.NODE_ENV === "production",
			sameSite: "lax",
			path: "/",
			maxAge: 24 * 60 * 60,
		});
	}
	response.cookies.set(SESSION_COOKIE, "", {
		httpOnly: true,
		secure: process.env.NODE_ENV === "production",
		sameSite: "lax",
		path: "/",
		maxAge: 0,
	});
	return response;
}
