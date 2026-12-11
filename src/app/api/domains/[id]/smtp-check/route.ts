import { NextResponse } from "next/server";
import { getEnv } from "@/lib/cloudflare";
import { requireUser } from "@/lib/auth/cookies";
import { getDomainForUser } from "@/lib/domains/service";
import { readProviderState } from "@/lib/domains/provider-state";
import { connectorQuery } from "@/lib/mail-connectors/registry";

type Params = { params: Promise<{ id: string }> };
type Check = { ok: boolean; error?: string; detail?: string };

/** Whether the SMTP settings work: connects, secures the connection and logs in. Saved until `?recheck=true`. */
export async function GET(request: Request, { params }: Params) {
	const { id } = await params;
	const env = getEnv();
	const user = await requireUser(env, request);
	const domain = await getDomainForUser(env, user.id, id);
	if (!domain) return NextResponse.json({ error: "Not found" }, { status: 404 });
	const recheck = new URL(request.url).searchParams.get("recheck") === "true";
	const check = await readProviderState<Check>(env, domain, "smtp-sending-view", () => connectorQuery<Check>(env, "smtp", "check", { ok: false, error: "The SMTP connector is not in this build" }), { recheck });
	return NextResponse.json(check, { headers: { "Cache-Control": "no-store" } });
}
