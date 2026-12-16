import { NextResponse } from "next/server";
import { z } from "zod";
import { addSendAs, getSendAsOptions, listSendAs } from "@/lib/send-as/service";
import { sendAsRoute } from "@/lib/send-as/route-utils";

const addSchema = z.object({
	address: z.string().min(3).max(254),
	name: z.string().max(100).nullable().optional(),
	replyTo: z.string().max(254).nullable().optional(),
});

export async function GET(request: Request) {
	return sendAsRoute(request, {}, async ({ env, userId, canDns }) => {
		const [options, addresses] = await Promise.all([getSendAsOptions(env), listSendAs(env, userId)]);
		// DNS records change the installation, so only people who manage domains can use them.
		return NextResponse.json({ options: { ...options, dnsAdminOnly: options.methods.dns && !canDns }, addresses }, { headers: { "Cache-Control": "no-store" } });
	});
}

export async function POST(request: Request) {
	return sendAsRoute(request, { write: true, limit: true, needsEnabled: true }, async ({ env, userId }) => {
		const parsed = addSchema.safeParse(await request.json().catch(() => null));
		if (!parsed.success) return NextResponse.json({ error: "Check the address and the details you entered" }, { status: 400 });
		return NextResponse.json({ address: await addSendAs(env, userId, parsed.data) }, { status: 201 });
	});
}
