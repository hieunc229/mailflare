import { NextResponse } from "next/server";
import { getDb } from "@mailflare/plugin-sdk/host/db";
import { requireUser } from "@mailflare/plugin-sdk/host/lib/auth/cookies";
import { getEnv } from "@mailflare/plugin-sdk/host/lib/cloudflare";
import { normalizeEmailAddress } from "@mailflare/plugin-sdk/host/lib/email/address";
import { addressesSeenInMailbox } from "../utils";
import { BlockDomainError, blockContact, blockSenderDomain } from "@mailflare/plugin-sdk/host/lib/contacts/service";
import { getMailboxAccessLevel } from "@mailflare/plugin-sdk/host/lib/mailboxes/access";
import type { BlockContactRequest } from "./types";
import { readJsonObject } from "@mailflare/plugin-sdk/host/lib/http/request";
import { appGate } from "@mailflare/plugin-sdk/host/lib/apps/gate";

async function postHandler(request: Request) {
	const env = getEnv();
	const user = await requireUser(env, request);
	const body = await readJsonObject<BlockContactRequest>(request);
	if (!body) return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
	if (!body.mailboxId || !body.address?.trim()) {
		return NextResponse.json({ error: "Mailbox and contact are required" }, { status: 400 });
	}

	const db = getDb(env);
	const access = await getMailboxAccessLevel(db, user, body.mailboxId);
	if (!access?.canManage) {
		return NextResponse.json({ error: "Mailbox not found" }, { status: 404 });
	}
	const address = normalizeEmailAddress(body.address);
	if (!access.isOwner && !(await addressesSeenInMailbox(db, access.mailbox.id, [address], user.id)).has(address)) {
		return NextResponse.json({ error: "Only the account owner can change this contact" }, { status: 403 });
	}

	const target = {
		userId: access.mailbox.userId,
		mailboxId: access.mailbox.id,
		domainId: access.mailbox.domainId,
		address: body.address,
	};
	if (body.scope === "domain") {
		try {
			return NextResponse.json({ domain: await blockSenderDomain(env, target) });
		} catch (error) {
			if (error instanceof BlockDomainError) return NextResponse.json({ error: "Could not block domain", code: error.code }, { status: 400 });
			throw error;
		}
	}
	const contact = await blockContact(env, target);
	return NextResponse.json({ contact });
}

export const POST = appGate("app-contacts", postHandler);
