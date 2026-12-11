import { getEnv } from "@/lib/cloudflare";
import { connectorRoute } from "@/lib/mail-connectors/registry";

export const dynamic = "force-dynamic";

/** Resend `email.bounced` and `email.complained`. Public; the connector checks the Svix signature. */
export async function POST(request: Request) {
	return connectorRoute(getEnv(), "resend", "events", { request });
}
