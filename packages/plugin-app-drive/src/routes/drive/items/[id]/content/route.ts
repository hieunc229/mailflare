import { authorizeDrive } from "@mailflare/plugin-sdk/host/lib/drive/auth";
import { getDriveItem, getDriveRole } from "@mailflare/plugin-sdk/host/lib/drive/access";
import { streamDriveFile } from "@mailflare/plugin-sdk/host/lib/drive/content";
import type { DriveItemParams } from "../types";
import { appGate } from "@mailflare/plugin-sdk/host/lib/apps/gate";

async function getHandler(request: Request, { params }: DriveItemParams) {
	const { id } = await params;
	const auth = await authorizeDrive(request);
	if (auth.error) return auth.error;
	const { env, db, user } = auth;
	const item = await getDriveItem(db, id);
	if (!item || !(await getDriveRole(db, user.id, item))) return new Response("Not found", { status: 404 });
	return streamDriveFile(env, request, item, new URL(request.url).searchParams.get("download") === "1");
}

export const GET = appGate("app-drive", getHandler);
