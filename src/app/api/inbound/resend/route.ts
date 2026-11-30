import { getEnv } from "@/lib/cloudflare";
import { connectorRoute } from "@/lib/mail-connectors/registry";

export const dynamic = "force-dynamic";

/** Resend's `email.received` webhook, registered with Resend: the address must not change. */
export async function POST(request: Request) {
	return connectorRoute(getEnv(), "resend", "inbound", { request });
}
