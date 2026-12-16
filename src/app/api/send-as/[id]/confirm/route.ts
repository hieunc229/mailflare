import { NextResponse } from "next/server";
import { z } from "zod";
import { confirmSendAsCode } from "@/lib/send-as/service";
import { sendAsRoute } from "@/lib/send-as/route-utils";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
	const { id } = await params;
	return sendAsRoute(request, { write: true, limit: true, needsEnabled: true }, async ({ env, userId }) => {
		const parsed = z.object({ code: z.string().trim().regex(/^\d{6}$/) }).safeParse(await request.json().catch(() => null));
		if (!parsed.success) return NextResponse.json({ error: "Enter the 6-digit code" }, { status: 400 });
		return NextResponse.json({ address: await confirmSendAsCode(env, userId, id, parsed.data.code) });
	});
}
