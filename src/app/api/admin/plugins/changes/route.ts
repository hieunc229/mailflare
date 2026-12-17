import { requireSessionUser } from "@/lib/api/auth";
import { isPrimaryAdmin } from "@/lib/auth/admin";
import { hasValidSessionMutationOrigin } from "@/lib/auth/origin";
import { getEnv } from "@/lib/cloudflare";
import { PluginChangeError } from "@/lib/plugins/admin";
import { pluginListChangeSchema } from "@/lib/plugins/change-request";
import { canSave } from "@/lib/plugins/changes-utils";
import { planPluginChanges, PluginPlanError, readSaveRecord, refreshSave, saveStatus, submitPluginChanges, undoLastSave } from "@/lib/plugins/changes";
import { isMissingTableError } from "@/lib/database-errors";

async function authorize(request: Request) {
	const env = getEnv();
	const auth = await requireSessionUser(env, request);
	if (auth.error) return { env, error: auth.error } as const;
	if (!isPrimaryAdmin(auth.user)) return { env, error: Response.json({ error: "Only the primary administrator can manage plugins" }, { status: 403 }) } as const;
	return { env, error: null, user: auth.user } as const;
}

/** Where the last save stands. Asks GitHub how its run went, so the screen can show "Deploying" until the new build is live. */
export async function GET(request: Request) {
	const access = await authorize(request);
	if (access.error) return access.error;
	await refreshSave(access.env).catch(() => null);
	return Response.json({ save: saveStatus(await readSaveRecord(access.env)) }, { headers: { "Cache-Control": "no-store" } });
}

/**
 * Plans a change to the plugin list (`save: false`, the default: nothing changes, the answer is what the confirmation
 * shows) or saves it (`save: true`: one run of the plugin update workflow, one deploy, however many plugins).
 */
export async function POST(request: Request) {
	const access = await authorize(request);
	if (access.error) return access.error;
	if (!hasValidSessionMutationOrigin(request)) return Response.json({ error: "Invalid origin" }, { status: 403 });
	const body = await request.json().catch(() => null);
	if (body && typeof body === "object" && (body as { undo?: unknown }).undo === true) {
		try {
			return Response.json({ save: await undoLastSave(access.env, { userId: access.user.id, surface: "admin" }) });
		} catch (error) {
			if (error instanceof PluginChangeError) return Response.json({ error: error.message }, { status: error.status });
			throw error;
		}
	}
	const parsed = pluginListChangeSchema.safeParse(body);
	if (!parsed.success) return Response.json({ error: "action and ids are required" }, { status: 400 });
	const { save, ...change } = parsed.data;
	try {
		const plan = await planPluginChanges(access.env, change);
		if (!save) return Response.json({ plan, canSave: canSave(plan) }, { headers: { "Cache-Control": "no-store" } });
		if (!canSave(plan)) return Response.json({ error: plan.problems[0] ?? "There is nothing to change", plan }, { status: 409 });
		return Response.json({ plan, save: await submitPluginChanges(access.env, { userId: access.user.id, surface: "admin" }, plan) });
	} catch (error) {
		if (error instanceof PluginPlanError) return Response.json({ error: error.message, plan: error.plan }, { status: error.status });
		if (error instanceof PluginChangeError) return Response.json({ error: error.message }, { status: error.status });
		if (isMissingTableError(error)) return Response.json({ error: "Apply pending database migrations first", code: "MIGRATION_REQUIRED" }, { status: 409 });
		throw error;
	}
}
