import { appGate } from "@/lib/apps/gate";
import { getEnv } from "@/lib/cloudflare";
import { handleJmapRequest } from "../../jmap/handler";

async function handle(request: Request) {
	return (await handleJmapRequest(request, getEnv())) ?? new Response("Not found", { status: 404 });
}

export const GET = appGate("app-email", handle);
export const POST = appGate("app-email", handle);
export const OPTIONS = appGate("app-email", handle);
