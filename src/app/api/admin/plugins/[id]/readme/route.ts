import { requireSessionUser } from "@/lib/api/auth";
import { isPrimaryAdmin } from "@/lib/auth/admin";
import { getEnv } from "@/lib/cloudflare";
import { readPluginLibrary } from "@/lib/plugins/plugin-index";

const MAX_BYTES = 200_000;

/** The README of a listed plugin, fetched from its repository (markdown). */
export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
	const env = getEnv();
	const auth = await requireSessionUser(env, request);
	if (auth.error) return auth.error;
	if (!isPrimaryAdmin(auth.user)) return Response.json({ error: "Only the primary administrator can manage plugins" }, { status: 403 });
	const { id } = await context.params;
	// The address comes from the plugin list, never from the request.
	const entry = (await readPluginLibrary(env).catch(() => null))?.entries.get(id);
	if (!entry) return Response.json({ error: "Plugin not found" }, { status: 404 });
	try {
		const response = await fetch(`https://raw.githubusercontent.com/${entry.repository}/HEAD/README.md`, { signal: AbortSignal.timeout(8000), headers: { Accept: "text/plain", "User-Agent": "mailflare" } });
		if (!response.ok) return Response.json({ content: "" }, { headers: { "Cache-Control": "no-store" } });
		return Response.json({ content: (await response.text()).slice(0, MAX_BYTES) }, { headers: { "Cache-Control": "no-store" } });
	} catch {
		return Response.json({ content: "" }, { headers: { "Cache-Control": "no-store" } });
	}
}
