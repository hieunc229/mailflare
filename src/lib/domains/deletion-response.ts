import { NextResponse } from "next/server";
import { mtaStsBlockedResponse } from "@/lib/deliverability/mta-sts-block-response";
import { DomainDeletionError, scheduleDomainDeletion } from "./deletion";
import { parseMailboxChoices } from "./deletion-utils";
import type { DomainDeletionBody } from "./deletion-types";
import type { DomainRow } from "./types";

export function deletionErrorResponse(error: unknown): NextResponse {
	if (error instanceof DomainDeletionError) return NextResponse.json({ error: error.message, code: error.code }, { status: error.status });
	console.error("Domain removal request failed", error);
	return NextResponse.json({ error: error instanceof Error ? error.message : "Failed to remove domain" }, { status: 400 });
}

/** The answer to a domain DELETE request, shared by the dashboard and the public API. */
export async function scheduleDeletionResponse(
	env: CloudflareEnv,
	domain: DomainRow,
	body: DomainDeletionBody | null,
	actorUserId: string,
): Promise<Response> {
	const force = body?.force === true;
	if (force && (typeof body?.confirm !== "string" || body.confirm.trim().toLowerCase() !== domain.hostname)) {
		return NextResponse.json({ error: `Type the domain name (${domain.hostname}) to confirm the forced delete` }, { status: 400 });
	}
	try {
		const deleteAfter = await scheduleDomainDeletion(env, domain, { mailboxes: parseMailboxChoices(body?.mailboxes), force }, actorUserId);
		return NextResponse.json({ ok: true, deleteAfter: deleteAfter.toISOString() });
	} catch (error) {
		return (await mtaStsBlockedResponse(error)) ?? deletionErrorResponse(error);
	}
}
