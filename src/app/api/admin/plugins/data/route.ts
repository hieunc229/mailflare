import { z } from "zod";
import { requireSessionUser } from "@/lib/api/auth";
import { isPrimaryAdmin } from "@/lib/auth/admin";
import { hasValidSessionMutationOrigin } from "@/lib/auth/origin";
import { getEnv } from "@/lib/cloudflare";
import { pluginChangeFailure } from "@/lib/plugins/change-response";
import { cleanupPluginData, describePluginData } from "@/lib/plugins/data";

const bodySchema = z.object({ id: z.string().min(1).max(60) });

async function authorize(request: Request) {
	const env = getEnv();
	const auth = await requireSessionUser(env, request);
	if (auth.error) return { env, error: auth.error } as const;
	if (!isPrimaryAdmin(auth.user)) return { env, error: Response.json({ error: "Only the primary administrator can manage plugins" }, { status: 403 }) } as const;
	return { env, error: null, user: auth.user } as const;
}

/** The tables an app owns, with row counts, and whether "Remove data" is possible now. */
export async function GET(request: Request) {
	const access = await authorize(request);
	if (access.error) return access.error;
	const id = new URL(request.url).searchParams.get("id") ?? "";
	try {
		return Response.json(await describePluginData(access.env, id), { headers: { "Cache-Control": "no-store" } });
	} catch (error) {
		return pluginChangeFailure(error);
	}
}

/** Drops the tables of an app that is switched off ("Remove data"). Cannot be undone. */
export async function POST(request: Request) {
	const access = await authorize(request);
	if (access.error) return access.error;
	if (!hasValidSessionMutationOrigin(request)) return Response.json({ error: "Invalid origin" }, { status: 403 });
	const parsed = bodySchema.safeParse(await request.json().catch(() => null));
	if (!parsed.success) return Response.json({ error: "id is required" }, { status: 400 });
	try {
		return Response.json(await cleanupPluginData(access.env, { userId: access.user.id, surface: "admin" }, parsed.data.id));
	} catch (error) {
		return pluginChangeFailure(error);
	}
}
