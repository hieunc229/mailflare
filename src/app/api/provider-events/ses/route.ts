import { NextResponse } from "next/server";
import { getEnv } from "@/lib/cloudflare";
import { MAX_EVENT_BYTES, processSesFeedback } from "@/lib/deliverability/provider-events";
import { RequestBodyTooLargeError } from "@/lib/http/errors";
import { readRawBody } from "@/lib/http/request";

export const dynamic = "force-dynamic";

/** SES bounce and complaint notifications over SNS (SNS posts JSON as text/plain). Public; token, topic and SNS signature are checked. */
export async function POST(request: Request) {
	let body: string;
	try {
		// Capped while reading: a chunked body declares no length.
		body = new TextDecoder().decode(await readRawBody(request, MAX_EVENT_BYTES));
	} catch (error) {
		if (error instanceof RequestBodyTooLargeError) return NextResponse.json({ error: "Body too large" }, { status: 413 });
		throw error;
	}
	const result = await processSesFeedback(getEnv(), {
		token: new URL(request.url).searchParams.get("token") ?? "",
		body,
	});
	return NextResponse.json(result.body, { status: result.status });
}
