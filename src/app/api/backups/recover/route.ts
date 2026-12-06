import { getClientIp } from "@/lib/auth/client-ip";
import { isSameOriginRequest } from "@/lib/auth/origin";
import { getBackupRecoverySecret, matchesBackupRecoverySecret, recoverFailedBackup } from "@/lib/backups/recovery";
import { getEnv } from "@/lib/cloudflare";
import { readFormDataBody } from "@/lib/http/request";
import { recoveryResponse } from "./utils";

export async function POST(request: Request) {
	const env = getEnv();
	const headers = { "Cache-Control": "no-store" };
	if (!getBackupRecoverySecret(env)) return new Response(null, { status: 404, headers });
	if (!isSameOriginRequest(request)) return new Response(null, { status: 403, headers });
	if (env.LOGIN_RATE_LIMIT && !(await env.LOGIN_RATE_LIMIT.limit({ key: `backup-recovery:${getClientIp(request) ?? "unknown"}` })).success) {
		return new Response("Too many recovery attempts", { status: 429, headers });
	}

	if (!request.headers.get("content-type")?.startsWith("application/x-www-form-urlencoded")) {
		return new Response("Invalid recovery request", { status: 400, headers });
	}
	const form = await readFormDataBody(request, 4096).catch(() => null);
	if (!form || !(await matchesBackupRecoverySecret(env, form.get("secret")))) return recoveryResponse(request, "unavailable");

	try {
		const recovered = await recoverFailedBackup(env);
		return recoveryResponse(request, recovered ? "recovered" : "unavailable");
	} catch (error) {
		console.error("Safety backup recovery failed", error);
		return recoveryResponse(request, "failed");
	}
}
