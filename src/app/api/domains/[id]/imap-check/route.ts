import { NextResponse } from "next/server";
import { getEnv } from "@/lib/cloudflare";
import { requireUser } from "@/lib/auth/cookies";
import { getDomainForUser } from "@/lib/domains/service";
import { readProviderState } from "@/lib/domains/provider-state";
import { mailConnector, MissingConnectorError } from "@/lib/mail-connectors/registry";

type Params = { params: Promise<{ id: string }> };
type Check = { ok: boolean; error?: string; detail?: string };

/** Whether the IMAP mailbox can be reached and logged in to. Saved until `?recheck=true`. */
export async function GET(request: Request, { params }: Params) {
	const { id } = await params;
	const env = getEnv();
	const user = await requireUser(env, request);
	const domain = await getDomainForUser(env, user.id, id);
	if (!domain) return NextResponse.json({ error: "Not found" }, { status: 404 });
	const recheck = new URL(request.url).searchParams.get("recheck") === "true";
	const check = await readProviderState<Check>(env, domain, "imap-receiving-view", async () => {
		try {
			const { connector, host } = mailConnector(env, "imap");
			const view = (await connector.receiving.view(host, domain, "")) as { ok: boolean; error?: string; host?: string; mailbox?: string } | null;
			return { ok: !!view?.ok, error: view?.error, detail: view?.ok ? `${view.host} (${view.mailbox})` : undefined };
		} catch (error) {
			return { ok: false, error: error instanceof MissingConnectorError ? error.message : error instanceof Error ? error.message : "Could not reach the IMAP server" };
		}
	}, { recheck });
	return NextResponse.json(check, { headers: { "Cache-Control": "no-store" } });
}
