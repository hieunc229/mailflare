import { getEnv } from "@/lib/cloudflare";
import { connectorRoute } from "@/lib/mail-connectors/registry";

export const dynamic = "force-dynamic";

/** SES bounce and complaint notifications over SNS. Public; the connector checks token, topic and signature. */
export async function POST(request: Request) {
	return connectorRoute(getEnv(), "ses", "events", { request });
}
