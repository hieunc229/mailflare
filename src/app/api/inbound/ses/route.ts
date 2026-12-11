import { getEnv } from "@/lib/cloudflare";
import { connectorRoute } from "@/lib/mail-connectors/registry";

export const dynamic = "force-dynamic";

/** SES inbound mail over SNS. The address is registered with SNS and must not change. */
export async function POST(request: Request) {
	return connectorRoute(getEnv(), "ses", "inbound", { request });
}
