import { NextResponse } from "next/server";
import { getEnv } from "@/lib/cloudflare";
import { requireSessionUser } from "@/lib/api/auth";
import { isPrimaryAdmin } from "@/lib/auth/admin";
import { hasValidSessionMutationOrigin } from "@/lib/auth/origin";
import { isMissingColumnError } from "@/lib/database-errors";
import { connectorRoute } from "@/lib/mail-connectors/registry";

const originOf = (env: CloudflareEnv, request: Request) => env.APP_URL?.trim() || new URL(request.url).origin;

async function authorize(request: Request) {
	const env = getEnv();
	const auth = await requireSessionUser(env, request);
	if (auth.error) return { error: auth.error };
	if (!isPrimaryAdmin(auth.user)) return { error: NextResponse.json({ error: "Forbidden" }, { status: 403 }) };
	if (!hasValidSessionMutationOrigin(request)) return { error: NextResponse.json({ error: "Invalid origin" }, { status: 403 }) };
	return { env };
}

function failure(error: unknown) {
	if (isMissingColumnError(error)) return NextResponse.json({ error: "Apply pending database migrations first", code: "MIGRATION_REQUIRED" }, { status: 409 });
	return NextResponse.json({ error: error instanceof Error ? error.message : "SES setup failed" }, { status: 502 });
}

/** Creates the SNS topic and points every SES sending domain's bounce and complaint notifications at it. */
export async function POST(request: Request) {
	const { env, error } = await authorize(request);
	if (error) return error;
	try {
		return await connectorRoute(env, "ses", "feed.setup", { origin: originOf(env, request) });
	} catch (cause) { return failure(cause); }
}

export async function DELETE(request: Request) {
	const { env, error } = await authorize(request);
	if (error) return error;
	try {
		return await connectorRoute(env, "ses", "feed.delete");
	} catch (cause) { return failure(cause); }
}
