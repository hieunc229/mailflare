import { and, desc, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@mailflare/plugin-sdk/host/db";
import { messages } from "@mailflare/plugin-sdk/host/db/schema";
import { requireSessionUser } from "@mailflare/plugin-sdk/host/lib/api/auth";
import { hasValidSessionMutationOrigin } from "@mailflare/plugin-sdk/host/lib/auth/origin";
import { getEnv } from "@mailflare/plugin-sdk/host/lib/cloudflare";
import { newId } from "@mailflare/plugin-sdk/host/lib/ids";
import { buildSnippet } from "@mailflare/plugin-sdk/host/lib/email/parse";
import { getDraftSender } from "../drafts/utils";
import { appGate } from "@mailflare/plugin-sdk/host/lib/apps/gate";

// Templates are outbound messages with status "template": they look like drafts
// in the database but no draft, folder or count query ever selects them.
async function getHandler(request: Request) {
	const env = getEnv();
	const auth = await requireSessionUser(env, request);
	if (auth.error) return auth.error;
	const rows = await getDb(env)
		.select({ id: messages.id, subject: messages.subject, htmlBody: messages.htmlBody, textBody: messages.textBody })
		.from(messages)
		.where(and(eq(messages.userId, auth.user.id), eq(messages.status, "template")))
		.orderBy(desc(messages.createdAt))
		.limit(200);
	return NextResponse.json({ templates: rows });
}

async function postHandler(request: Request) {
	const env = getEnv();
	const auth = await requireSessionUser(env, request);
	if (auth.error) return auth.error;
	if (!hasValidSessionMutationOrigin(request)) return NextResponse.json({ error: "Invalid origin" }, { status: 403 });
	const input = (await request.json().catch(() => null)) as { mailboxId?: string | null; from?: string; title?: string; html?: string; text?: string } | null;
	const title = input?.title?.trim().slice(0, 200);
	const html = input?.html ?? "";
	const text = input?.text ?? "";
	if (!title || !(html.trim() || text.trim())) return NextResponse.json({ error: "Enter a title and content." }, { status: 400 });
	const sender = await getDraftSender(env, auth.user.id, { mailboxId: input?.mailboxId, from: input?.from });
	if ("error" in sender) return NextResponse.json({ error: sender.error }, { status: 403 });
	const id = newId("msg");
	await getDb(env).insert(messages).values({
		id,
		userId: auth.user.id,
		mailboxId: sender.mailboxId,
		direction: "outbound",
		fromAddr: sender.fromAddr,
		toAddr: "",
		subject: title,
		snippet: buildSnippet(text || null, html || null),
		textBody: text || null,
		htmlBody: html || null,
		status: "template",
		// Private to its author, like a draft, even in a shared mailbox.
		privateDraft: true,
		read: true,
	});
	return NextResponse.json({ template: { id, subject: title, htmlBody: html || null, textBody: text || null } }, { status: 201 });
}

export const GET = appGate("app-email", getHandler);
export const POST = appGate("app-email", postHandler);
