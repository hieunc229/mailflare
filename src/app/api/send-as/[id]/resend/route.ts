import { NextResponse } from "next/server";
import { resendSendAsCode } from "@/lib/send-as/service";
import { sendAsRoute } from "@/lib/send-as/route-utils";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
	const { id } = await params;
	return sendAsRoute(request, { write: true, limit: true, needsEnabled: true }, async ({ env, userId }) => {
		await resendSendAsCode(env, userId, id);
		return NextResponse.json({ ok: true });
	});
}
