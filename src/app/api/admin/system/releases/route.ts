import { z } from "zod";
import { requireSessionUser } from "@/lib/api/auth";
import { isPrimaryAdmin } from "@/lib/auth/admin";
import { hasValidSessionMutationOrigin } from "@/lib/auth/origin";
import { getEnv } from "@/lib/cloudflare";
import { auditPluginChange } from "@/lib/plugins/admin";
import { changeReleasePin, loadOlderReleases, ReleaseError } from "@/lib/plugins/releases";
import { PluginChangeError } from "@/lib/plugins/admin";

const body = z.object({
	id: z.string().min(1).max(60),
	version: z.string().regex(/^\d+\.\d+\.\d+(?:-[\w.]+)?$/),
	/** The option the admin picked on the screen; without one the answer is the assessment (409), nothing changes. */
	decision: z.enum(["upgrade", "downgrade", "downgrade-anyway", "update-core-first", "update-dependency-first", "stay", "restore-backup", "cancel"]).optional(),
});

/** Chooses a release of a plugin: pins it in the list file so the next build fetches exactly that version. */
export async function POST(request: Request) {
	const env = getEnv();
	const auth = await requireSessionUser(env, request);
	if (auth.error) return auth.error;
	if (!isPrimaryAdmin(auth.user)) return Response.json({ error: "Only the primary administrator can change plugin versions" }, { status: 403 });
	if (!hasValidSessionMutationOrigin(request)) return Response.json({ error: "Invalid origin" }, { status: 403 });
	const parsed = body.safeParse(await request.json().catch(() => null));
	if (!parsed.success) return Response.json({ error: "id and version are required" }, { status: 400 });
	try {
		const change = await changeReleasePin(env, { userId: auth.user.id, surface: "admin" }, parsed.data.id, parsed.data.version, parsed.data.decision);
		await auditPluginChange(env, auth.user.id, "release", { pluginId: parsed.data.id, version: parsed.data.version, decision: parsed.data.decision, state: change.state, surface: "admin" }).catch(() => undefined);
		return Response.json(change);
	} catch (error) {
		if (error instanceof ReleaseError) return Response.json({ error: error.message, assessment: error.assessment ?? null }, { status: error.status });
		if (error instanceof PluginChangeError) return Response.json({ error: error.message }, { status: error.status });
		return Response.json({ error: error instanceof Error ? error.message : "Could not change the version" }, { status: 502 });
	}
}

/** Reads a plugin's older releases from its repository; the plugin list only has the latest. */
export async function PUT(request: Request) {
	const env = getEnv();
	const auth = await requireSessionUser(env, request);
	if (auth.error) return auth.error;
	if (!isPrimaryAdmin(auth.user)) return Response.json({ error: "Only the primary administrator can change plugin versions" }, { status: 403 });
	if (!hasValidSessionMutationOrigin(request)) return Response.json({ error: "Invalid origin" }, { status: 403 });
	const parsed = body.pick({ id: true }).safeParse(await request.json().catch(() => null));
	if (!parsed.success) return Response.json({ error: "id is required" }, { status: 400 });
	try {
		await loadOlderReleases(env, parsed.data.id);
		return Response.json({ ok: true });
	} catch (error) {
		if (error instanceof ReleaseError) return Response.json({ error: error.message }, { status: error.status });
		return Response.json({ error: error instanceof Error ? error.message : "Could not read the releases" }, { status: 502 });
	}
}
