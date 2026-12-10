import { and, eq, isNull } from "drizzle-orm";
import { NextResponse } from "next/server";
import { driveItems } from "@mailflare/plugin-sdk/host/db/schema";
import { authorizeDrive } from "@mailflare/plugin-sdk/host/lib/drive/auth";
import { withoutTrashedAncestors } from "@mailflare/plugin-sdk/host/lib/drive/access";
import { appGate } from "@mailflare/plugin-sdk/host/lib/apps/gate";

/** Every folder the user owns (not trashed), flat; the client builds the tree for the "Move to folder" menu. */
async function getHandler(request: Request) {
	const auth = await authorizeDrive(request);
	if (auth.error) return auth.error;
	const { db, user } = auth;
	const rows = await db.select().from(driveItems).where(and(eq(driveItems.ownerId, user.id), eq(driveItems.kind, "folder"), isNull(driveItems.trashedAt))).limit(2000);
	const folders = await withoutTrashedAncestors(db, rows);
	return NextResponse.json({ folders: folders.map((folder) => ({ id: folder.id, name: folder.name, parentId: folder.parentId })) });
}

export const GET = appGate("app-drive", getHandler);
