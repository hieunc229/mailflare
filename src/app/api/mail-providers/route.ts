import { NextResponse } from "next/server";
import { getEnv } from "@/lib/cloudflare";
import { requireUser } from "@/lib/auth/cookies";
import { listMailProviders } from "@/lib/mail-connectors/providers";

/** The mail providers this build offers on the Domains page: the five that ship with Mailflare, if built, and every connector plugin. */
export async function GET(request: Request) {
	await requireUser(getEnv(), request);
	return NextResponse.json({ providers: listMailProviders() }, { headers: { "Cache-Control": "no-store" } });
}
