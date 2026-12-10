import { requireSessionUser } from "@/lib/api/auth";
import { appGate } from "@/lib/apps/gate";
import { getEnv } from "@/lib/cloudflare";
import { videoCallsReady } from "@/lib/meetings/service";

/** Whether the event editor may offer "Add video call": the app is on and an admin chose a provider. */
async function getHandler(request: Request) {
	const env = getEnv();
	const auth = await requireSessionUser(env, request);
	if (auth.error) return auth.error;
	return Response.json({ ready: await videoCallsReady(env) }, { headers: { "Cache-Control": "no-store" } });
}

export const GET = appGate("app-video-calls", getHandler);
