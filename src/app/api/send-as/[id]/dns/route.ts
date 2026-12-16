import { NextResponse } from "next/server";
import { z } from "zod";
import { sendAsDns } from "@/lib/send-as/service";
import { sendAsRoute } from "@/lib/send-as/route-utils";

type Params = { params: Promise<{ id: string }> };

export async function GET(request: Request, { params }: Params) {
	const { id } = await params;
	return sendAsRoute(request, { needsEnabled: true }, async ({ env, userId, canDns }) => {
		if (!canDns) return NextResponse.json({ error: "Only an admin can use DNS records" }, { status: 403 });
		return NextResponse.json(await sendAsDns(env, userId, id, "view"), { headers: { "Cache-Control": "no-store" } });
	});
}

/** `setup` registers the domain with the provider and returns its records; `verify` asks the provider to check them. */
export async function POST(request: Request, { params }: Params) {
	const { id } = await params;
	return sendAsRoute(request, { write: true, limit: true, needsEnabled: true }, async ({ env, userId, canDns }) => {
		if (!canDns) return NextResponse.json({ error: "Only an admin can use DNS records" }, { status: 403 });
		const parsed = z.object({ action: z.enum(["setup", "verify"]) }).safeParse(await request.json().catch(() => null));
		if (!parsed.success) return NextResponse.json({ error: "Unknown action" }, { status: 400 });
		return NextResponse.json(await sendAsDns(env, userId, id, parsed.data.action));
	});
}
