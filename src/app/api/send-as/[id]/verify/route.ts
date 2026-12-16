import { NextResponse } from "next/server";
import { z } from "zod";
import { startSendAsVerification } from "@/lib/send-as/service";
import { sendAsRoute } from "@/lib/send-as/route-utils";

const schema = z.object({
	method: z.enum(["code", "dns", "smtp"]),
	smtp: z.object({
		host: z.string().min(1).max(253),
		port: z.number().int().min(1).max(65535).nullable().optional(),
		security: z.enum(["tls", "starttls"]),
		username: z.string().min(1).max(254),
		password: z.string().min(1).max(1024),
	}).optional(),
});

/** Picks how a pending address is verified: sends the code, sets up its domain, or tests its SMTP login. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
	const { id } = await params;
	return sendAsRoute(request, { write: true, limit: true, needsEnabled: true }, async ({ env, userId, canDns }) => {
		const parsed = schema.safeParse(await request.json().catch(() => null));
		if (!parsed.success) return NextResponse.json({ error: "Check the details you entered" }, { status: 400 });
		// DNS records change the installation (domains, provider setup), so only people who manage domains may use them.
		if (parsed.data.method === "dns" && !canDns) return NextResponse.json({ error: "Only an admin can verify with DNS records" }, { status: 403 });
		return NextResponse.json({ address: await startSendAsVerification(env, userId, id, parsed.data) });
	});
}
