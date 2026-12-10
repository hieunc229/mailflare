import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { driveItems } from "@mailflare/plugin-sdk/host/db/schema";
import { newId } from "@mailflare/plugin-sdk/host/lib/ids";
import { authorizeDrive } from "@mailflare/plugin-sdk/host/lib/drive/auth";
import { getDriveItem } from "@mailflare/plugin-sdk/host/lib/drive/access";
import type { DriveItemParams } from "../types";
import { appGate } from "@mailflare/plugin-sdk/host/lib/apps/gate";

/** Turns the "anyone with the link can view" URL on or off. Turning it off invalidates the old token. */
async function postHandler(request: Request, { params }: DriveItemParams) {
	const { id } = await params;
	const auth = await authorizeDrive(request, true);
	if (auth.error) return auth.error;
	const item = await getDriveItem(auth.db, id);
	if (!item || item.ownerId !== auth.user.id || item.trashedAt) return NextResponse.json({ error: "Not found" }, { status: 404 });
	const body = await request.json().catch(() => ({})) as { enabled?: unknown };
	const linkToken = body.enabled ? item.linkToken ?? `${newId()}${newId()}`.replace(/[^A-Za-z0-9]/g, "").slice(0, 32) : null;
	await auth.db.update(driveItems).set({ linkToken }).where(eq(driveItems.id, id));
	return NextResponse.json({ linkToken });
}

export const POST = appGate("app-drive", postHandler);
