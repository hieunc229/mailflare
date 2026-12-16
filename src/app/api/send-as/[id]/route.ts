import { NextResponse } from "next/server";
import { z } from "zod";
import { removeSendAs, updateSendAs } from "@/lib/send-as/service";
import { sendAsRoute } from "@/lib/send-as/route-utils";

type Params = { params: Promise<{ id: string }> };

const patchSchema = z.object({ name: z.string().max(100).nullable().optional(), replyTo: z.string().max(254).nullable().optional() });

export async function PATCH(request: Request, { params }: Params) {
	const { id } = await params;
	return sendAsRoute(request, { write: true }, async ({ env, userId }) => {
		const parsed = patchSchema.safeParse(await request.json().catch(() => null));
		if (!parsed.success) return NextResponse.json({ error: "Check the details you entered" }, { status: 400 });
		return NextResponse.json({ address: await updateSendAs(env, userId, id, parsed.data) });
	});
}

export async function DELETE(request: Request, { params }: Params) {
	const { id } = await params;
	return sendAsRoute(request, { write: true }, async ({ env, userId }) => {
		await removeSendAs(env, userId, id);
		return NextResponse.json({ ok: true });
	});
}
