import { NextResponse } from "next/server";
import { getEnv } from "@/lib/cloudflare";
import { MAX_EVENT_BYTES, processResendEvent } from "@/lib/deliverability/provider-events";
import { RequestBodyTooLargeError } from "@/lib/http/errors";
import { readRawBody } from "@/lib/http/request";

export const dynamic = "force-dynamic";

/** Resend `email.bounced` and `email.complained`. Public; authenticated by the Svix signature of the events webhook. */
export async function POST(request: Request) {
	let body: string;
	try {
		// Capped while reading: a chunked body declares no length.
		body = new TextDecoder().decode(await readRawBody(request, MAX_EVENT_BYTES));
	} catch (error) {
		if (error instanceof RequestBodyTooLargeError) return NextResponse.json({ error: "Body too large" }, { status: 413 });
		throw error;
	}
	const result = await processResendEvent(getEnv(), {
		body,
		headers: {
			id: request.headers.get("svix-id"),
			timestamp: request.headers.get("svix-timestamp"),
			signature: request.headers.get("svix-signature"),
		},
	});
	return NextResponse.json(result.body, { status: result.status });
}
