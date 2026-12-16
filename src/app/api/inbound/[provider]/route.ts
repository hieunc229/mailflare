import { getEnv } from "@/lib/cloudflare";
import { connectorRoute, findMailConnector } from "@/lib/mail-connectors/registry";

export const dynamic = "force-dynamic";

/**
 * The webhook of a mail connector plugin that receives by being called (`routes.inbound`). Public: the connector
 * checks the provider's signature itself. Resend and Amazon SES keep their own addresses, which must not change.
 */
export async function POST(request: Request, { params }: { params: Promise<{ provider: string }> }) {
	const { provider } = await params;
	if (!/^[a-z][a-z0-9-]{0,40}$/.test(provider) || !findMailConnector(provider)?.routes.inbound) return Response.json({ error: "Not found" }, { status: 404 });
	return connectorRoute(getEnv(), provider, "inbound", { request });
}
