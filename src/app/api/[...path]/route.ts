import { dispatchAppRoute } from "@/plugins/app-routes";

type Context = { params: Promise<{ path: string[] }> };

/** The one API entry every app can use: an address under /api that no file in src/app answers goes to the app that owns it. */
async function handle(request: Request, { params }: Context) {
	return dispatchAppRoute(request, (await params).path);
}

export const GET = handle;
export const POST = handle;
export const PUT = handle;
export const PATCH = handle;
export const DELETE = handle;
export const HEAD = handle;
export const OPTIONS = handle;
