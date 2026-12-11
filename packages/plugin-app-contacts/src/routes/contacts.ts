import { NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { getDb } from "@mailflare/plugin-sdk/host/db";
import { contacts } from "@mailflare/plugin-sdk/host/db/schema";
import { requireUser } from "@mailflare/plugin-sdk/host/lib/auth/cookies";
import { deleteAvatarImages } from "@mailflare/plugin-sdk/host/lib/avatar-images";
import { getEnv } from "@mailflare/plugin-sdk/host/lib/cloudflare";
import { normalizeEmailAddress } from "@mailflare/plugin-sdk/host/lib/email/address";
import { importGravatarAvatar } from "@mailflare/plugin-sdk/host/lib/contacts/gravatar";
import { mirrorContactDeleted, mirrorContactSaved } from "../dav/contact-hooks";
import { getMailboxAccessLevel } from "@mailflare/plugin-sdk/host/lib/mailboxes/access";
import { getPersonalIdentityForAddress, syncPersonalIdentity } from "@mailflare/plugin-sdk/host/lib/profile/sync";
import { parseAddress } from "@mailflare/plugin-sdk/host/lib/utils";
import type { ContactRequestInput } from "./types";
import { addressesSeenInMailbox, CONTACTS_LIST_MAX_LIMIT, getContactByEmail, getContactDetailsData, listContacts, parseContactsLimit, saveManualContact, toContactDetails } from "./utils";
import { readJsonObject } from "@mailflare/plugin-sdk/host/lib/http/request";
import { appGate } from "@mailflare/plugin-sdk/host/lib/apps/gate";

async function getHandler(request: Request) {
	const env = getEnv();
	const user = await requireUser(env, request);
	const url = new URL(request.url);
	const mailboxId = url.searchParams.get("mailboxId");
	const email = normalizeEmailAddress(url.searchParams.get("address") ?? "");
	if (!mailboxId) {
		return NextResponse.json({ error: "Mailbox and contact are required" }, { status: 400 });
	}

	const db = getDb(env);
	const access = await getMailboxAccessLevel(db, user, mailboxId);
	if (!access?.canRead) {
		return NextResponse.json({ error: "Mailbox not found" }, { status: 404 });
	}

	// No address means a listing: the search box on the Contacts page and the
	// composer's suggestions both read this shape.
	// A delegate of a shared mailbox is not the owner of its contacts: they only see addresses on its mail.
	const ownerOnly = !access.isOwner;
	if (!email) {
		const limit = parseContactsLimit(url.searchParams.get("limit"));
		let rows = await listContacts(db, {
			userId: access.mailbox.userId,
			query: (url.searchParams.get("q") ?? "").trim(),
			limit: ownerOnly ? CONTACTS_LIST_MAX_LIMIT : limit,
		});
		if (ownerOnly) {
			const seen = await addressesSeenInMailbox(db, access.mailbox.id, rows.map((contact) => contact.email), user.id);
			rows = rows.filter((contact) => seen.has(contact.email)).slice(0, limit);
		}
		return NextResponse.json({
			contacts: rows.map((contact) => toContactDetails(contact)),
		});
	}

	if (ownerOnly && !(await addressesSeenInMailbox(db, access.mailbox.id, [email], user.id)).has(email)) {
		return NextResponse.json({ contact: { email, displayName: null, hasAvatar: false, source: null, blocked: false, lastSeenAt: null } });
	}

	const storedContact = toContactDetails(await getContactByEmail(db, access.mailbox.userId, email));
	// Phones, addresses, notes and so on from an import: private to the address book's owner. A delegate of a shared
	// mailbox, even with full access, gets the contact without them. One extra read, single lookup only.
	const details = storedContact && access.isOwner ? await getContactDetailsData(db, access.mailbox.userId, email) : null;
	const account = await getPersonalIdentityForAddress(db, access.mailbox.userId, email);
	const contact = account
		? {
				...(storedContact ?? {}),
				email,
				displayName: account.name,
				hasAvatar: !!account.avatarKey,
				source: "manual" as const,
				blocked: storedContact?.blocked ?? false,
				lastSeenAt: storedContact?.lastSeenAt ?? null,
			}
		: storedContact;
	return NextResponse.json({
		contact: contact ? { ...contact, ...(details ? { details } : {}) } : {
			email,
			displayName: null,
			hasAvatar: false,
			source: null,
			blocked: false,
			lastSeenAt: null,
		},
	});
}

async function postHandler(request: Request) {
	const env = getEnv();
	const user = await requireUser(env, request);
	const body = await readJsonObject<ContactRequestInput>(request);
	if (!body) return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
	const email = normalizeEmailAddress(body.address ?? "");
	const displayName = body.displayName?.trim() || null;
	if (!body.mailboxId || !parseAddress(email) || (displayName && displayName.length > 100)) {
		return NextResponse.json({ error: "A valid contact is required" }, { status: 400 });
	}

	const db = getDb(env);
	const access = await getMailboxAccessLevel(db, user, body.mailboxId);
	if (!access?.canManage) {
		return NextResponse.json({ error: "Mailbox not found" }, { status: 404 });
	}
	if (!access.isOwner && !(await addressesSeenInMailbox(db, access.mailbox.id, [email], user.id)).has(email)) {
		return NextResponse.json({ error: "Only the account owner can change this contact" }, { status: 403 });
	}

	// The address can be one of the user's own accounts; keep its name in step like PATCH does.
	const account = await getPersonalIdentityForAddress(db, access.mailbox.userId, email);
	if (account && account.userId === user.id && displayName) {
		await syncPersonalIdentity(db, {
			userId: account.userId,
			name: displayName,
			avatarKey: account.avatarKey,
		});
	}
	const existing = await getContactByEmail(db, access.mailbox.userId, email);
	const saved = await saveManualContact(db, {
		userId: access.mailbox.userId,
		email,
		displayName,
	});
	// A user with an address book (CalDAV/CardDAV set up) also gets the contact as a card on their devices.
	if (saved) await mirrorContactSaved(env, access.mailbox.userId, saved);
	if (!existing && saved) {
		const avatarKey = await importGravatarAvatar(env, access.mailbox.userId, email);
		if (avatarKey) {
			await db.update(contacts).set({ avatarKey }).where(eq(contacts.id, saved.id));
			return NextResponse.json({ contact: { ...toContactDetails(saved), hasAvatar: true } });
		}
	}
	return NextResponse.json({ contact: toContactDetails(saved) });
}

async function patchHandler(request: Request) {
	const env = getEnv();
	const user = await requireUser(env, request);
	const body = await readJsonObject<ContactRequestInput>(request);
	if (!body) return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
	const email = normalizeEmailAddress(body.address ?? "");
	const displayName = body.displayName?.trim() ?? "";
	if (!body.mailboxId || !email || !displayName || displayName.length > 100) {
		return NextResponse.json({ error: "A valid contact name is required" }, { status: 400 });
	}

	const db = getDb(env);
	const access = await getMailboxAccessLevel(db, user, body.mailboxId);
	if (!access?.canManage) {
		return NextResponse.json({ error: "Mailbox not found" }, { status: 404 });
	}
	if (!access.isOwner && !(await addressesSeenInMailbox(db, access.mailbox.id, [email], user.id)).has(email)) {
		return NextResponse.json({ error: "Only the account owner can change this contact" }, { status: 403 });
	}
	const account = await getPersonalIdentityForAddress(db, access.mailbox.userId, email);
	if (account) {
		if (account.userId !== user.id) {
			return NextResponse.json({ error: "Only the account owner can change this contact" }, { status: 403 });
		}
		await syncPersonalIdentity(db, {
			userId: account.userId,
			name: displayName,
			avatarKey: account.avatarKey,
		});
	}
	const renamed = await saveManualContact(db, {
		userId: access.mailbox.userId,
		email,
		displayName,
	});
	if (renamed) await mirrorContactSaved(env, access.mailbox.userId, renamed);
	return NextResponse.json({ contact: toContactDetails(renamed) });
}

async function deleteHandler(request: Request) {
	const env = getEnv();
	const user = await requireUser(env, request);
	const url = new URL(request.url);
	const mailboxId = url.searchParams.get("mailboxId");
	const email = normalizeEmailAddress(url.searchParams.get("address") ?? "");
	if (!mailboxId || !email) {
		return NextResponse.json({ error: "Mailbox and contact are required" }, { status: 400 });
	}

	const db = getDb(env);
	const access = await getMailboxAccessLevel(db, user, mailboxId);
	if (!access?.canManage) {
		return NextResponse.json({ error: "Mailbox not found" }, { status: 404 });
	}
	if (!access.isOwner && !(await addressesSeenInMailbox(db, access.mailbox.id, [email], user.id)).has(email)) {
		return NextResponse.json({ error: "Only the account owner can change this contact" }, { status: 403 });
	}

	// The owner's own address carries their account avatar; only they may remove it, as PATCH requires.
	const account = await getPersonalIdentityForAddress(db, access.mailbox.userId, email);
	if (account && account.userId !== user.id) {
		return NextResponse.json({ error: "Only the account owner can change this contact" }, { status: 403 });
	}
	const existing = await getContactByEmail(db, access.mailbox.userId, email);
	// The card goes first: when it cannot be changed the contact stays, and the user can try again.
	if (existing && !(await mirrorContactDeleted(env, access.mailbox.userId, existing))) {
		return NextResponse.json({ error: "The address book could not be updated. Try again." }, { status: 409 });
	}
	if (existing?.avatarKey) {
		await deleteAvatarImages(env.BUCKET, existing.avatarKey);
	}
	await db
		.delete(contacts)
		.where(and(eq(contacts.userId, access.mailbox.userId), eq(contacts.email, email)));
	return NextResponse.json({ ok: true });
}

export const GET = appGate("app-contacts", getHandler);
export const POST = appGate("app-contacts", postHandler);
export const PATCH = appGate("app-contacts", patchHandler);
export const DELETE = appGate("app-contacts", deleteHandler);
