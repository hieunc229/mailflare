import { getEnv } from "@/lib/cloudflare";
import { connectorRoute, findMailConnector } from "@/lib/mail-connectors/registry";

export const dynamic = "force-dynamic";

/** Bounce and complaint events of a mail connector plugin (`routes.events`). Public: the connector verifies the sender. */
export async function POST(request: Request, { params }: { params: Promise<{ provider: string }> }) {
	const { provider } = await params;
	if (!/^[a-z][a-z0-9-]{0,40}$/.test(provider) || !findMailConnector(provider)?.routes.events) return Response.json({ error: "Not found" }, { status: 404 });
	return connectorRoute(getEnv(), provider, "events", { request });
}
