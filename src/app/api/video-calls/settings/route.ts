import { z } from "zod";
import { requireSessionUser } from "@/lib/api/auth";
import { appGate } from "@/lib/apps/gate";
import { isPrimaryAdmin } from "@/lib/auth/admin";
import { hasValidSessionMutationOrigin } from "@/lib/auth/origin";
import { getEnv } from "@/lib/cloudflare";
import { getChosenVideoProvider, listVideoProviders, setChosenVideoProvider } from "@/lib/meetings/settings";
import { auditPluginChange } from "@/lib/plugins/admin";

async function authorize(request: Request) {
	const env = getEnv();
	const auth = await requireSessionUser(env, request);
	if (auth.error) return { env, error: auth.error } as const;
	if (!isPrimaryAdmin(auth.user)) return { env, error: Response.json({ error: "Only the primary administrator can change video call settings" }, { status: 403 }) } as const;
	return { env, error: null, user: auth.user } as const;
}

const overview = async (env: CloudflareEnv) => ({ providers: listVideoProviders(), chosen: await getChosenVideoProvider(env) });

async function getHandler(request: Request) {
	const access = await authorize(request);
	if (access.error) return access.error;
	return Response.json(await overview(access.env), { headers: { "Cache-Control": "no-store" } });
}

const schema = z.object({ provider: z.string().min(1).max(64).nullable() });

/** Chooses the video provider (or none). Rooms already made keep the provider that made them. */
async function putHandler(request: Request) {
	const access = await authorize(request);
	if (access.error) return access.error;
	if (!hasValidSessionMutationOrigin(request)) return Response.json({ error: "Invalid origin" }, { status: 403 });
	const parsed = schema.safeParse(await request.json().catch(() => null));
	if (!parsed.success) return Response.json({ error: "provider is required (a provider id, or null for none)" }, { status: 400 });
	if (parsed.data.provider && !listVideoProviders().some((entry) => entry.provider === parsed.data.provider)) return Response.json({ error: "That video provider is not in this build" }, { status: 400 });
	await setChosenVideoProvider(access.env, parsed.data.provider);
	await auditPluginChange(access.env, access.user.id, "video-provider", { provider: parsed.data.provider, surface: "admin" });
	return Response.json(await overview(access.env));
}

export const GET = appGate("app-video-calls", getHandler);
export const PUT = appGate("app-video-calls", putHandler);
