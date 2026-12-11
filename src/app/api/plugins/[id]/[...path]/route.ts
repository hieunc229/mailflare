import { getEnv } from "@/lib/cloudflare";
import { dispatchPluginRoute } from "@/lib/plugins/routes";

type Context = { params: Promise<{ id: string; path: string[] }> };

async function handle(request: Request, { params }: Context) {
	const { id, path } = await params;
	return dispatchPluginRoute(getEnv(), request, id, path);
}

export const GET = handle;
export const POST = handle;
export const PUT = handle;
export const PATCH = handle;
export const DELETE = handle;
