import { NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { getDb } from "@/db";
import { mailboxes, users } from "@/db/schema";
import { adminApiKeyRevocations } from "@/lib/api/admin-key-revocation";
import { isPrimaryAdmin } from "@/lib/auth/admin";
import { hasValidSessionMutationOrigin } from "@/lib/auth/origin";
import { getSessionTokenFromRequestHeaders } from "@/lib/auth/session";
import { authorizeSecurityChange } from "@/lib/auth/webauthn/authorize";
import { bumpSecurityVersion } from "@/lib/auth/webauthn/grants";
import { authError } from "@/lib/http/auth-error";
import { readJsonBody } from "@/lib/http/request";
import { requireTeamAdmin } from "../../utils";
import type { AccountRouteParams } from "../types";
import { selectAccountById } from "../utils";

export async function POST(request: Request, { params }: AccountRouteParams) {
	const access = await requireTeamAdmin(request);
	if (access.error) return access.error;
	const actor = access.user!;
	if (!isPrimaryAdmin(actor)) {
		return NextResponse.json({ error: "Only the primary admin can transfer the role" }, { status: 403 });
	}
	if (!hasValidSessionMutationOrigin(request)) {
		return NextResponse.json({ error: "Invalid origin" }, { status: 403 });
	}
	const { id } = await params;
	const db = getDb(access.env);
	const target = await selectAccountById(db, id);
	if (!target) {
		return NextResponse.json({ error: "Account not found" }, { status: 404 });
	}
	if (target.id === actor.id) {
		return NextResponse.json({ error: "You are already the primary admin" }, { status: 400 });
	}
	if (target.disabled) {
		return NextResponse.json({ error: "Enable this account before transferring the primary admin role" }, { status: 400 });
	}
	// The primary mailbox is the new primary admin's first mailbox, so they need one.
	const [ownMailbox] = await db.select({ id: mailboxes.id }).from(mailboxes)
		.where(and(eq(mailboxes.userId, target.id), eq(mailboxes.type, "personal"))).limit(1);
	if (!ownMailbox) {
		return NextResponse.json({ error: "Create a mailbox for this account before transferring the primary admin role" }, { status: 400 });
	}
	const body = (await readJsonBody(request, 16 * 1024).catch(() => null)) as { password?: string; stepUpToken?: string; code?: string } | null;
	if (!(await authorizeSecurityChange(
		access.env,
		actor,
		getSessionTokenFromRequestHeaders(request),
		body ?? {},
		"admin.transfer_primary",
		{ targetUserId: target.id },
	))) {
		return authError("verification_required", 401);
	}
	// One atomic switch: the old owner steps down exactly as the new one steps up, and the admin API
	// keys they minted as primary admin stop working with the role.
	const revocations = await adminApiKeyRevocations(db, actor.id);
	await db.batch([
		db.update(users).set({ isPrimaryAdmin: false }).where(eq(users.id, actor.id)),
		db.update(users).set({ isPrimaryAdmin: true, role: "admin" }).where(eq(users.id, target.id)),
		...revocations,
	]);
	// Proofs and recovery links issued under the old roles stop working with them.
	await bumpSecurityVersion(db, actor.id);
	await bumpSecurityVersion(db, target.id);
	return NextResponse.json({ ok: true });
}
