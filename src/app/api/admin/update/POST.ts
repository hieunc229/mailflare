import { NextResponse } from "next/server";
import { authorizeAdminRequest, dispatchUpdateWorkflow, getUpdateStatus } from "./utils";
import { isNodeRuntime } from "@/lib/runtime";
import { getAutoUpdateSettings } from "@/lib/update/auto-update";
import { hasValidSessionMutationOrigin } from "@/lib/auth/origin";

export async function POST(request: Request) {
	const authorization = await authorizeAdminRequest(request);
	if ("error" in authorization) return authorization.error;
	if (!hasValidSessionMutationOrigin(request)) return NextResponse.json({ error: "Invalid origin" }, { status: 403 });
	if (isNodeRuntime(authorization.env)) {
		return NextResponse.json({ error: "Self-hosted installs update by pulling the new container image and restarting." }, { status: 400 });
	}

	try {
		const { channel } = await getAutoUpdateSettings(authorization.env);
		const status = await getUpdateStatus(authorization.env, channel);
		const dispatch = await dispatchUpdateWorkflow(status.targetCommit ?? status.targetTag);

		return NextResponse.json({ ok: true, ...dispatch }, { status: 202 });
	} catch (error) {
		const message = error instanceof Error ? error.message : "Could not trigger the update workflow";
		const status = message.includes("must be configured") ? 503 : 502;
		return NextResponse.json({ error: message }, { status });
	}
}